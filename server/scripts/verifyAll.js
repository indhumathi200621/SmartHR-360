require('dotenv').config();

const prisma = require('../src/config/prisma');

const apiBaseUrl = (process.env.VERIFY_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
const password = process.env.VERIFY_PASSWORD;
const accounts = [
  { role: 'HR_MANAGER', email: process.env.VERIFY_HR_EMAIL || 'priya.hr@virtualtechservices.com' },
  { role: 'TEAM_LEADER', email: process.env.VERIFY_TL_EMAIL || 'karthik.tl@virtualtechservices.com' },
  { role: 'EMPLOYEE', email: process.env.VERIFY_EMPLOYEE_EMAIL || 'divya.emp@virtualtechservices.com' },
];
const results = [];
const attendanceVerificationIds = new Set();
const temporaryAttendanceIds = new Set();
const temporaryFixtureIds = new Set();

function record(name, status, detail) {
  results.push({ name, status, detail });
}

function parseJson(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

async function request(path, { method = 'GET', cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  return {
    status: response.status,
    body: parseJson(await response.text()),
    cookie: (response.headers.get('set-cookie') || '').split(';', 1)[0],
  };
}

function verificationReason(response) {
  return response.body?.verification?.failureReason || response.body?.error || '';
}

function trackVerification(response) {
  const id = response.body?.verification?.id;
  if (id) attendanceVerificationIds.add(id);
}

async function run() {
  if (!password) {
    throw new Error('Set VERIFY_PASSWORD in the environment before running this verification script.');
  }

  const sessions = new Map();
  for (const account of accounts) {
    try {
      const response = await request('/auth/login', {
        method: 'POST',
        body: { email: account.email, password },
      });
      const passed = response.status === 200 &&
        response.body?.user?.role === account.role &&
        response.cookie.startsWith('token=');
      if (passed) {
        sessions.set(account.role, {
          cookie: response.cookie,
          user: response.body.user,
        });
      }
      record(`Login: ${account.role}`, passed ? 'PASS' : 'FAIL', `HTTP ${response.status}`);
    } catch (error) {
      record(`Login: ${account.role}`, 'FAIL', error.message);
    }
  }

  try {
    const invalid = await request('/auth/login', {
      method: 'POST',
      body: { email: accounts[2].email, password: `${password}-invalid` },
    });
    record('Invalid password returns 401', invalid.status === 401 ? 'PASS' : 'FAIL', `HTTP ${invalid.status}`);
  } catch (error) {
    record('Invalid password returns 401', 'FAIL', error.message);
  }

  const hr = sessions.get('HR_MANAGER');
  const tl = sessions.get('TEAM_LEADER');
  const employee = sessions.get('EMPLOYEE');

  if (hr) {
    try {
      const officeResponse = await request('/office', { cookie: hr.cookie });
      const office = officeResponse.body;
      const officeMatches = officeResponse.status === 200 &&
        Math.abs(office?.latitude - 13.1241128) < 0.0000001 &&
        Math.abs(office?.longitude - 80.1469252) < 0.0000001 &&
        office?.geofenceRadiusMeters === 50;
      record(
        'Configured Ambattur office geofence',
        officeMatches ? 'PASS' : 'FAIL',
        `HTTP ${officeResponse.status}; ${office?.latitude}, ${office?.longitude}, ${office?.geofenceRadiusMeters}m`,
      );
    } catch (error) {
      record('Configured Ambattur office geofence', 'FAIL', error.message);
    }
  } else {
    record('Configured Ambattur office geofence', 'SKIP', 'HR login failed');
  }

  const restrictedChecks = [
    { path: '/dashboard/hr', method: 'GET', label: 'HR dashboard' },
    {
      path: '/office',
      method: 'PUT',
      label: 'Office update',
      body: { latitude: 13.1241128, longitude: 80.1469252, geofenceRadiusMeters: 50 },
    },
    { path: '/admin/audit-logs', method: 'GET', label: 'Admin audit logs' },
  ];
  for (const account of [
    { role: 'EMPLOYEE', session: employee },
    { role: 'TEAM_LEADER', session: tl },
  ]) {
    for (const check of restrictedChecks) {
      const name = `${account.role} denied: ${check.label}`;
      if (!account.session) {
        record(name, 'SKIP', 'Login failed');
        continue;
      }
      try {
        const response = await request(check.path, {
          method: check.method,
          cookie: account.session.cookie,
          body: check.body,
        });
        record(name, response.status === 403 ? 'PASS' : 'FAIL', `HTTP ${response.status}`);
      } catch (error) {
        record(name, 'FAIL', error.message);
      }
    }
  }

  if (!employee) {
    for (const checkName of [
      'Duplicate check-in is rejected',
      'Check-out without check-in is rejected',
      'Outside-geofence check-in is rejected',
      'Poor-accuracy check-in is rejected',
    ]) {
      record(checkName, 'SKIP', 'Employee login failed');
    }
    return;
  }

  let office;
  let today;
  try {
    const [officeResponse, attendanceResponse] = await Promise.all([
      request('/office', { cookie: employee.cookie }),
      request('/attendance/my', { cookie: employee.cookie }),
    ]);
    office = officeResponse.body;
    today = attendanceResponse.body?.today;
    if (officeResponse.status !== 200 || attendanceResponse.status !== 200 || !today?.dateString) {
      throw new Error(`Office HTTP ${officeResponse.status}; attendance HTTP ${attendanceResponse.status}`);
    }
  } catch (error) {
    for (const checkName of [
      'Duplicate check-in is rejected',
      'Check-out without check-in is rejected',
      'Outside-geofence check-in is rejected',
      'Poor-accuracy check-in is rejected',
    ]) {
      record(checkName, 'SKIP', error.message);
    }
    return;
  }

  let currentAttendance;
  try {
    currentAttendance = await prisma.attendance.findUnique({
      where: {
        userId_dateString: {
          userId: employee.user.id,
          dateString: today.dateString,
        },
      },
      select: { id: true, checkInTime: true, checkOutTime: true },
    });
  } catch (error) {
    record('Attendance state inspection', 'FAIL', error.message);
  }

  const databaseHost = (() => {
    try {
      return new URL(process.env.DATABASE_URL).hostname;
    } catch {
      return '';
    }
  })();
  const localDatabase = ['localhost', '127.0.0.1', '[::1]'].includes(databaseHost);
  const baseCoordinates = {
    latitude: Number.isFinite(office?.latitude) ? office.latitude : 13.1241128,
    longitude: Number.isFinite(office?.longitude) ? office.longitude : 80.1469252,
  };
  const invalidFace = { liveDescriptor: [], livenessPassed: false };

  let duplicateFixtureId = null;
  let duplicateFixtureVerificationIds = [];
  let duplicateCookie = employee.cookie;
  let duplicateCanRun = Boolean(currentAttendance?.checkInTime);

  const allowTemporaryFixture = localDatabase || process.env.VERIFY_ALLOW_ATTENDANCE_FIXTURE === 'true';
  if (!duplicateCanRun && !currentAttendance && allowTemporaryFixture) {
    try {
      const checkInTime = new Date();
      const fixture = await prisma.attendance.create({
        data: {
          userId: employee.user.id,
          dateString: today.dateString,
          checkInTime,
          status: 'PRESENT',
        },
        select: { id: true },
      });
      duplicateFixtureId = fixture.id;
      temporaryFixtureIds.add(fixture.id);
      duplicateCanRun = true;
    } catch (error) {
      record('Duplicate check-in fixture setup', 'FAIL', error.message);
    }
  }

  if (duplicateCanRun) {
    try {
      const response = await request('/attendance/check-in', {
        method: 'POST',
        cookie: duplicateCookie,
        body: { ...baseCoordinates, accuracy: 10, ...invalidFace },
      });
      trackVerification(response);
      const reason = verificationReason(response);
      const passed = response.status === 400 && /already checked in today/i.test(reason);
      record('Duplicate check-in is rejected', passed ? 'PASS' : 'FAIL', `HTTP ${response.status}; ${reason || 'no failure reason'}`);
    } catch (error) {
      record('Duplicate check-in is rejected', 'FAIL', error.message);
    }
  } else {
    record(
      'Duplicate check-in is rejected',
      'SKIP',
      currentAttendance
        ? 'No same-day check-in exists; the script will not alter existing attendance.'
        : 'No same-day check-in exists; set VERIFY_ALLOW_ATTENDANCE_FIXTURE=true to create and remove a temporary fixture.',
    );
  }

  if (duplicateFixtureId) {
    try {
      const fixtureVerifications = await prisma.attendanceVerification.findMany({
        where: { attendanceId: duplicateFixtureId },
        select: { id: true },
      });
      duplicateFixtureVerificationIds = fixtureVerifications.map(({ id }) => id);
      if (duplicateFixtureVerificationIds.length) {
        await prisma.attendanceVerification.deleteMany({
          where: { id: { in: duplicateFixtureVerificationIds } },
        });
      }
      await prisma.attendance.deleteMany({ where: { id: duplicateFixtureId } });
      temporaryFixtureIds.delete(duplicateFixtureId);
      duplicateFixtureId = null;
      record('Duplicate check-in fixture cleanup', 'PASS', 'Temporary attendance and verification rows removed');
    } catch (error) {
      record('Duplicate check-in fixture cleanup', 'FAIL', error.message);
    }
  }

  if (currentAttendance && !currentAttendance.checkInTime) {
    try {
      const response = await request('/attendance/check-out', {
        method: 'POST',
        cookie: employee.cookie,
        body: { ...baseCoordinates, accuracy: 10, ...invalidFace },
      });
      trackVerification(response);
      const reason = verificationReason(response);
      const passed = response.status === 400 && /check-in is required before checking out/i.test(reason);
      record('Check-out without check-in is rejected', passed ? 'PASS' : 'FAIL', `HTTP ${response.status}; ${reason || 'no failure reason'}`);
    } catch (error) {
      record('Check-out without check-in is rejected', 'FAIL', error.message);
    }
  } else if (!currentAttendance) {
    try {
      const response = await request('/attendance/check-out', {
        method: 'POST',
        cookie: employee.cookie,
        body: { ...baseCoordinates, accuracy: 10, ...invalidFace },
      });
      trackVerification(response);
      const reason = verificationReason(response);
      const passed = response.status === 400 && /check-in is required before checking out/i.test(reason);
      if (response.body?.attendance?.id) temporaryAttendanceIds.add(response.body.attendance.id);
      record('Check-out without check-in is rejected', passed ? 'PASS' : 'FAIL', `HTTP ${response.status}; ${reason || 'no failure reason'}`);
    } catch (error) {
      record('Check-out without check-in is rejected', 'FAIL', error.message);
    }
  } else {
    record('Check-out without check-in is rejected', 'SKIP', 'A same-day check-in exists; the script will not change it.');
  }

  const officeConfigured = Number.isFinite(office?.latitude) && Number.isFinite(office?.longitude);
  if (!officeConfigured) {
    record('Outside-geofence check-in is rejected', 'SKIP', 'Office coordinates are not configured.');
    record('Poor-accuracy check-in is rejected', 'SKIP', 'Office coordinates are not configured.');
  } else {
    try {
      const response = await request('/attendance/check-in', {
        method: 'POST',
        cookie: employee.cookie,
        body: {
          latitude: office.latitude + 0.01,
          longitude: office.longitude,
          accuracy: 10,
          ...invalidFace,
        },
      });
      trackVerification(response);
      const reason = verificationReason(response);
      const passed = response.status === 400 && /outside the \d+m office geofence/i.test(reason);
      if (!currentAttendance && response.body?.attendance?.id) temporaryAttendanceIds.add(response.body.attendance.id);
      record('Outside-geofence check-in is rejected', passed ? 'PASS' : 'FAIL', `HTTP ${response.status}; ${reason || 'no failure reason'}`);
    } catch (error) {
      record('Outside-geofence check-in is rejected', 'FAIL', error.message);
    }

    try {
      const response = await request('/attendance/check-in', {
        method: 'POST',
        cookie: employee.cookie,
        body: {
          ...baseCoordinates,
          accuracy: 51,
          ...invalidFace,
        },
      });
      trackVerification(response);
      const reason = verificationReason(response);
      const passed = response.status === 400 && /GPS accuracy too poor/i.test(reason);
      if (!currentAttendance && response.body?.attendance?.id) temporaryAttendanceIds.add(response.body.attendance.id);
      record('Poor-accuracy check-in is rejected', passed ? 'PASS' : 'FAIL', `HTTP ${response.status}; ${reason || 'no failure reason'}`);
    } catch (error) {
      record('Poor-accuracy check-in is rejected', 'FAIL', error.message);
    }
  }
}

async function cleanupAttendanceRows() {
  const cleanupErrors = [];
  if (attendanceVerificationIds.size) {
    try {
      await prisma.attendanceVerification.deleteMany({
        where: { id: { in: [...attendanceVerificationIds] } },
      });
    } catch (error) {
      cleanupErrors.push(error.message);
    }
  }

  for (const id of temporaryFixtureIds) {
    try {
      await prisma.attendanceVerification.deleteMany({ where: { attendanceId: id } });
      await prisma.attendance.deleteMany({ where: { id } });
      temporaryFixtureIds.delete(id);
    } catch (error) {
      cleanupErrors.push(error.message);
    }
  }

  for (const id of temporaryAttendanceIds) {
    try {
      const attendance = await prisma.attendance.findUnique({
        where: { id },
        select: {
          id: true,
          checkInTime: true,
          checkOutTime: true,
          status: true,
          _count: { select: { verifications: true, corrections: true } },
        },
      });
      if (
        attendance &&
        !attendance.checkInTime &&
        !attendance.checkOutTime &&
        attendance.status === 'ABSENT' &&
        attendance._count.verifications === 0 &&
        attendance._count.corrections === 0
      ) {
        await prisma.attendance.deleteMany({ where: { id, status: 'ABSENT', checkInTime: null, checkOutTime: null } });
      }
    } catch (error) {
      cleanupErrors.push(error.message);
    }
  }

  record(
    'Rejected attendance test cleanup',
    cleanupErrors.length ? 'FAIL' : 'PASS',
    cleanupErrors.length ? cleanupErrors.join('; ') : 'Test verification rows and newly created empty attendance rows removed',
  );
}

function printResults() {
  const nameWidth = Math.max(34, ...results.map(({ name }) => name.length));
  console.log('\nSmartHR 360 backend verification');
  console.log(`${'CHECK'.padEnd(nameWidth)}  RESULT  DETAILS`);
  console.log(`${'-'.repeat(nameWidth)}  ------  -------`);
  for (const { name, status, detail } of results) {
    console.log(`${name.padEnd(nameWidth)}  ${status.padEnd(6)}  ${detail}`);
  }
  const passed = results.filter(({ status }) => status === 'PASS').length;
  const failed = results.filter(({ status }) => status === 'FAIL').length;
  const skipped = results.filter(({ status }) => status === 'SKIP').length;
  console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
}

run()
  .catch((error) => {
    record('Verification runner', 'FAIL', error.message);
  })
  .finally(async () => {
    await cleanupAttendanceRows();
    printResults();
    await prisma.$disconnect();
    if (results.some(({ status }) => status === 'FAIL')) process.exitCode = 1;
  });
