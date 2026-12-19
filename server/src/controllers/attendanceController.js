const { asyncHandler } = require('../utils/asyncHandler');
const prisma = require('../config/prisma');
const { decryptDescriptor, encryptDescriptor, isFaceDescriptor } = require('../utils/cryptoUtils');
const { haversineDistanceMeters, isValidCoordinate, validateGpsAccuracy } = require('../utils/geoUtils');
const { deleteFaceSnapshot, parseSnapshotDataUrl, saveFaceSnapshot } = require('../utils/snapshotUtils');

const IST = 'Asia/Kolkata';
const FACE_MATCH_THRESHOLD = 0.48;
const DEFAULT_SHIFT = { startTime: '09:30', endTime: '18:30', graceMinutes: 15 };
const attendanceStatuses = ['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE'];

function istDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function istTimeSeconds(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return values.hour * 3600 + values.minute * 60 + values.second;
}

function parseClockSeconds(clock) {
  const match = typeof clock === 'string' && clock.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 : null;
}

function formatWorkingHours(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

function faceDistance(descriptorA, descriptorB) {
  const sum = descriptorA.reduce((total, value, index) => total + (value - descriptorB[index]) ** 2, 0);
  return Math.sqrt(sum);
}

function isValidMonth(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return false;
  return true;
}

function isValidDateString(dateString) {
  if (typeof dateString !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) return false;
  const parsed = new Date(`${dateString}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateString;
}

function monthRange(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  const finalDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(finalDay).padStart(2, '0')}` };
}

function validUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function addFailure(failures, message) {
  if (!failures.includes(message)) failures.push(message);
}

function validationError(res, message) {
  return res.status(400).json({ error: message });
}

const getFaceStatus = asyncHandler(async (req, res) => {
  const enrollment = await prisma.faceEnrollment.findUnique({
    where: { userId: req.user.id },
    select: { isActive: true, consentGiven: true, consentAt: true },
  });
  return res.json({
    isEnrolled: Boolean(enrollment && enrollment.isActive),
    consentGiven: Boolean(enrollment && enrollment.consentGiven),
    consentAt: enrollment ? enrollment.consentAt : null,
  });
});

async function saveFaceEnrollment(req, targetUserId, { consentGiven, descriptor, snapshot }) {
  if (consentGiven !== true) {
    const error = new Error('Biometric consent is required before face enrollment');
    error.status = 400;
    throw error;
  }
  if (!isFaceDescriptor(descriptor)) {
    const error = new Error('A valid 128-value face descriptor is required');
    error.status = 400;
    throw error;
  }
  try {
    parseSnapshotDataUrl(snapshot);
  } catch (error) {
    console.error('[attendanceController.enrollFace] Invalid enrollment snapshot', error);
    error.status = 400;
    throw error;
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, isActive: true },
  });
  if (!targetUser || !targetUser.isActive) {
    const error = new Error('The employee account is unavailable for face enrollment');
    error.status = 404;
    throw error;
  }

  const encryptedDescriptor = encryptDescriptor(descriptor);
  const snapshotPath = await saveFaceSnapshot(snapshot);
  let priorSnapshotPath = null;
  let enrollment;
  try {
    enrollment = await prisma.$transaction(async (tx) => {
      const current = await tx.faceEnrollment.findUnique({
        where: { userId: targetUserId },
        select: { referenceImagePath: true },
      });
      priorSnapshotPath = current ? current.referenceImagePath : null;
      const consentAt = new Date();
      const saved = await tx.faceEnrollment.upsert({
        where: { userId: targetUserId },
        update: {
          consentGiven: true,
          consentAt,
          encryptedDescriptor,
          referenceImagePath: snapshotPath,
          isActive: true,
        },
        create: {
          userId: targetUserId,
          consentGiven: true,
          consentAt,
          encryptedDescriptor,
          referenceImagePath: snapshotPath,
          isActive: true,
        },
        select: { id: true, consentGiven: true, consentAt: true, isActive: true },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: targetUserId === req.user.id ? 'ENROLL_FACE' : 'ENROLL_FACE_FOR_USER',
          entityType: 'FaceEnrollment',
          entityId: saved.id,
          ipAddress: req.ip,
          metadata: { consentGiven: true, userId: targetUserId },
        },
      });
      return saved;
    });
  } catch (error) {
    console.error('[attendanceController.enrollFace] Enrollment transaction failed', error);
    await deleteFaceSnapshot(snapshotPath);
    throw error;
  }
  if (priorSnapshotPath && priorSnapshotPath !== snapshotPath) {
    await deleteFaceSnapshot(priorSnapshotPath);
  }
  return enrollment;
}

const enrollFace = asyncHandler(async (req, res) => {
  const enrollment = await saveFaceEnrollment(req, req.user.id, req.body || {});
  return res.status(201).json({ isEnrolled: enrollment.isActive, consentGiven: enrollment.consentGiven, consentAt: enrollment.consentAt });
});

const enrollFaceForUser = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.userId)) return validationError(res, 'A valid user ID is required');
  const enrollment = await saveFaceEnrollment(req, req.params.userId, req.body || {});
  return res.status(201).json({
    userId: req.params.userId,
    isEnrolled: enrollment.isActive,
    consentGiven: enrollment.consentGiven,
    consentAt: enrollment.consentAt,
  });
});

const deleteFace = asyncHandler(async (req, res) => {
  const targetUserId = req.body?.userId || req.query.userId || req.user.id;
  if (!validUuid(targetUserId)) return validationError(res, 'A valid user ID is required');
  if (targetUserId !== req.user.id && req.user.role !== 'HR_MANAGER') {
    return res.status(403).json({ error: 'You may only reset your own face enrollment' });
  }

  const deleted = await prisma.$transaction(async (tx) => {
    const enrollment = await tx.faceEnrollment.findUnique({
      where: { userId: targetUserId },
      select: { id: true, referenceImagePath: true },
    });
    if (!enrollment) {
      const error = new Error('No face enrollment exists for this user');
      error.status = 404;
      throw error;
    }
    await tx.faceEnrollment.delete({ where: { id: enrollment.id } });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'DELETE_FACE_ENROLLMENT',
        entityType: 'FaceEnrollment',
        entityId: enrollment.id,
        ipAddress: req.ip,
        metadata: { userId: targetUserId },
      },
    });
    return enrollment;
  });
  await deleteFaceSnapshot(deleted.referenceImagePath);
  return res.json({ message: 'Face enrollment removed successfully' });
});

async function findCurrentShift(tx, userId, dateString) {
  const dateStart = new Date(`${dateString}T00:00:00.000Z`);
  const assignment = await tx.employeeShift.findFirst({
    where: {
      userId,
      effectiveFrom: { lte: dateStart },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: dateStart } }],
      shift: { isActive: true },
    },
    orderBy: { effectiveFrom: 'desc' },
    select: { shift: { select: { startTime: true, endTime: true, graceMinutes: true } } },
  });
  if (assignment) return assignment.shift;
  const generalShift = await tx.shift.findFirst({
    where: { name: 'General Shift', isActive: true },
    select: { startTime: true, endTime: true, graceMinutes: true },
  });
  return generalShift || DEFAULT_SHIFT;
}

async function recordVerification(req, action, res) {
  const body = req.body || {};
  const { latitude, longitude, accuracy, liveDescriptor, livenessPassed } = body;
  const now = new Date();
  const dateString = istDateString(now);
  const validCoordinates = isValidCoordinate(latitude, longitude);
  const accuracyResult = validateGpsAccuracy(accuracy, 50);
  const failures = [];

  const office = await prisma.officeLocation.findFirst({
    where: { name: 'Virtual Tech Services', isActive: true },
    orderBy: { updatedAt: 'desc' },
    select: { latitude: true, longitude: true, geofenceRadiusMeters: true },
  });
  const officeConfigured = Boolean(office && office.latitude !== null && office.longitude !== null);
  if (!officeConfigured) addFailure(failures, 'Office GPS geofence is not configured');
  if (!validCoordinates) addFailure(failures, 'GPS coordinates are missing or invalid');
  if (!accuracyResult.valid) addFailure(failures, accuracyResult.message);
  const distanceMeters = validCoordinates && officeConfigured
    ? haversineDistanceMeters(latitude, longitude, office.latitude, office.longitude)
    : null;
  const gpsPassed = Boolean(
    officeConfigured &&
    validCoordinates &&
    accuracyResult.valid &&
    distanceMeters <= office.geofenceRadiusMeters,
  );
  if (officeConfigured && validCoordinates && distanceMeters > office.geofenceRadiusMeters) {
    addFailure(failures, `Outside the ${office.geofenceRadiusMeters}m office geofence`);
  }

  const identity = await prisma.user.findUnique({
    where: { id: req.user.id },
    select: {
      firstName: true,
      lastName: true,
      employeeId: true,
      faceEnrollment: {
        select: { id: true, encryptedDescriptor: true, isActive: true },
      },
    },
  });
  const enrollment = identity?.faceEnrollment;
  const matchedUserName = identity ? `${identity.firstName} ${identity.lastName}` : 'Unknown employee';
  const matchedEmployeeId = identity?.employeeId || req.user.employeeId || null;
  let faceMatchScore = null;
  let facePassed = false;
  let faceVerificationError = null;
  const faceCount = Number.isInteger(body.faceCount) ? body.faceCount : null;
  const invalidFaceCount = faceCount !== null && faceCount !== 1;
  if (faceCount === 0) {
    addFailure(failures, 'No face detected by the camera');
  } else if (faceCount !== null && faceCount > 1) {
    addFailure(failures, 'Multiple faces detected. Ensure only the employee is in view');
  } else if (invalidFaceCount) {
    addFailure(failures, 'The detected face count is invalid');
  }
  if (!enrollment || !enrollment.isActive) {
    addFailure(failures, 'Complete face enrollment before checking attendance');
  }
  if (enrollment?.isActive && !invalidFaceCount && !isFaceDescriptor(liveDescriptor)) {
    addFailure(failures, 'A valid live 128-value face descriptor is required');
  } else if (enrollment?.isActive && !invalidFaceCount && isFaceDescriptor(liveDescriptor)) {
    try {
      const enrolledDescriptor = decryptDescriptor(enrollment.encryptedDescriptor);
      faceMatchScore = faceDistance(enrolledDescriptor, liveDescriptor);
      if (faceMatchScore > FACE_MATCH_THRESHOLD) {
        addFailure(failures, `Face match failed (distance ${faceMatchScore.toFixed(3)} exceeds ${FACE_MATCH_THRESHOLD})`);
      }
    } catch (error) {
      console.error('[attendanceController.recordVerification] Stored face enrollment verification failed', error);
      faceVerificationError = error;
      addFailure(failures, 'Stored face enrollment could not be verified');
    }
  }
  if (livenessPassed !== true) addFailure(failures, 'Live presence check across two consecutive frames failed');
  facePassed = Boolean(
    enrollment &&
    enrollment.isActive &&
    (faceCount === null || faceCount === 1) &&
    isFaceDescriptor(liveDescriptor) &&
    faceMatchScore !== null &&
    faceMatchScore <= FACE_MATCH_THRESHOLD &&
    livenessPassed === true,
  );

  let snapshotPath = null;
  let snapshotError = null;
  try {
    snapshotPath = await saveFaceSnapshot(body.snapshot);
  } catch (error) {
    console.error('[attendanceController.recordVerification] Face snapshot save failed', error);
    if (error instanceof TypeError || error instanceof RangeError) {
      addFailure(failures, error.message);
    } else {
      snapshotError = error;
      addFailure(failures, 'The face snapshot could not be saved to private storage');
    }
  }

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const attendanceKey = { userId: req.user.id, dateString };
      await tx.attendance.upsert({
        where: { userId_dateString: attendanceKey },
        create: { ...attendanceKey, status: 'ABSENT' },
        update: {},
      });
      await tx.$queryRaw`SELECT "id" FROM "Attendance" WHERE "userId" = ${req.user.id}::uuid AND "dateString" = ${dateString} FOR UPDATE`;
      let attendance = await tx.attendance.findUnique({
        where: { userId_dateString: attendanceKey },
      });
      if (action === 'CHECK_IN' && attendance && attendance.checkInTime) {
        addFailure(failures, 'You have already checked in today');
      }
      if (action === 'CHECK_OUT' && (!attendance || !attendance.checkInTime)) {
        addFailure(failures, 'A check-in is required before checking out');
      }
      if (action === 'CHECK_OUT' && attendance && attendance.checkOutTime) {
        addFailure(failures, 'You have already checked out today');
      }
      const overallPassed = failures.length === 0;
      let earlyDepartureNote = null;

      if (overallPassed && action === 'CHECK_IN') {
        const shift = await findCurrentShift(tx, req.user.id, dateString);
        const shiftStart = parseClockSeconds(shift.startTime);
        const lateAfter = shiftStart === null ? null : shiftStart + shift.graceMinutes * 60;
        const status = lateAfter !== null && istTimeSeconds(now) > lateAfter ? 'LATE' : 'PRESENT';
        attendance = await tx.attendance.update({
          where: { id: attendance.id },
          data: { checkInTime: now, status, earlyDepartureNote: null },
        });
      } else if (overallPassed && action === 'CHECK_OUT') {
        const shift = await findCurrentShift(tx, req.user.id, dateString);
        const totalWorkingMinutes = Math.round((now - attendance.checkInTime) / 60000);
        let status = attendance.status;
        if (totalWorkingMinutes < 120) status = 'ABSENT';
        else if (totalWorkingMinutes < 300) status = 'HALF_DAY';

        const shiftEnd = parseClockSeconds(shift.endTime);
        if (shiftEnd !== null && istTimeSeconds(now) < shiftEnd) {
          earlyDepartureNote = `Checked out before scheduled shift end (${shift.endTime}).`;
        }
        attendance = await tx.attendance.update({
          where: { id: attendance.id },
          data: {
            checkOutTime: now,
            totalWorkingMinutes,
            status,
            earlyDepartureNote,
          },
        });
      }

      const verification = await tx.attendanceVerification.create({
        data: {
          attendanceId: attendance.id,
          type: action,
          latitude: validCoordinates ? latitude : null,
          longitude: validCoordinates ? longitude : null,
          accuracyMeters: Number.isFinite(accuracy) ? accuracy : null,
          distanceMeters,
          gpsPassed,
          faceMatchScore,
          livenessPassed: typeof livenessPassed === 'boolean' ? livenessPassed : null,
          facePassed,
          overallPassed,
          failureReason: failures.length ? failures.join('; ') : null,
          photoPath: snapshotPath,
        },
        select: {
          id: true,
          type: true,
          accuracyMeters: true,
          distanceMeters: true,
          faceMatchScore: true,
          gpsPassed: true,
          facePassed: true,
          livenessPassed: true,
          overallPassed: true,
          failureReason: true,
          verifiedAt: true,
        },
      });
      if (earlyDepartureNote) {
        await tx.auditLog.create({
          data: {
            actorId: req.user.id,
            action: 'EARLY_DEPARTURE',
            entityType: 'Attendance',
            entityId: attendance.id,
            ipAddress: req.ip,
            metadata: { note: earlyDepartureNote, dateString, checkOutTime: now.toISOString() },
          },
        });
      }
      return { attendance, verification, overallPassed };
    });
  } catch (error) {
    console.error('[attendanceController.recordVerification] Attendance transaction failed', error);
    if (snapshotPath) await deleteFaceSnapshot(snapshotPath);
    throw error;
  }

  if (snapshotError) throw snapshotError;
  if (faceVerificationError) throw faceVerificationError;
  const roundedFaceDistance = faceMatchScore === null ? null : Number(faceMatchScore.toFixed(3));
  const confidencePercent = faceMatchScore === null
    ? 0
    : Math.round(Math.max(0, Math.min(100, (1 - faceMatchScore) * 100)));
  const predictionMessage = facePassed
    ? `Identity Verified: ${matchedUserName} (${matchedEmployeeId}) • ${confidencePercent}% Match`
    : faceCount === 0
      ? 'No face detected — center your face in good light'
      : faceCount !== null && faceCount > 1
        ? 'Multiple faces detected — ensure only the employee is in view'
        : faceMatchScore !== null && faceMatchScore > FACE_MATCH_THRESHOLD
          ? `Face Mismatch — Live face does not match ${matchedUserName} (${matchedEmployeeId})`
          : `Identity Not Verified: ${matchedUserName} (${matchedEmployeeId})`;
  const identityPrediction = {
    matchedUserName,
    matchedEmployeeId,
    faceDistance: roundedFaceDistance,
    confidencePercent,
    facePassed,
    predictionMessage,
  };
  const verification = { ...result.verification, ...identityPrediction };
  return res.status(result.overallPassed ? 200 : 400).json({
    attendance: result.attendance,
    verification,
    ...identityPrediction,
    error: result.overallPassed ? undefined : verification.failureReason,
  });
}

const checkIn = asyncHandler(async (req, res) => recordVerification(req, 'CHECK_IN', res));
const checkOut = asyncHandler(async (req, res) => recordVerification(req, 'CHECK_OUT', res));

function mapHistoryRow(row, now = new Date()) {
  const isOpenToday = row.dateString === istDateString(now) && row.checkInTime && !row.checkOutTime;
  const workingMinutes = isOpenToday
    ? Math.max(0, Math.round((now.getTime() - new Date(row.checkInTime).getTime()) / 60000))
    : row.totalWorkingMinutes;
  return {
    ...row,
    totalWorkingMinutes: workingMinutes,
    workingHours: formatWorkingHours(workingMinutes),
    distanceMeters: row.verifications.length ? row.verifications[row.verifications.length - 1].distanceMeters : null,
    verifications: row.verifications.map((verification) => {
      const publicVerification = { ...verification };
      delete publicVerification.latitude;
      delete publicVerification.longitude;
      delete publicVerification.photoPath;
      return publicVerification;
    }),
  };
}

const getMyAttendance = asyncHandler(async (req, res) => {
  const requestedMonth = req.query.month;
  const month = requestedMonth || istDateString().slice(0, 7);
  if (!isValidMonth(month)) return validationError(res, 'Month must use YYYY-MM format');
  const now = new Date();
  const todayDate = istDateString(now);
  const { start, end } = monthRange(month);
  const [today, rows] = await Promise.all([
    prisma.attendance.findUnique({
      where: { userId_dateString: { userId: req.user.id, dateString: todayDate } },
      include: { verifications: { orderBy: { verifiedAt: 'asc' } } },
    }),
    prisma.attendance.findMany({
      where: { userId: req.user.id, dateString: { gte: start, lte: end } },
      orderBy: { dateString: 'asc' },
      include: { verifications: { orderBy: { verifiedAt: 'asc' } } },
    }),
  ]);
  const monthlyHistory = rows.map((row) => mapHistoryRow(row, now));
  const monthlyWorkingMinutes = monthlyHistory.reduce((total, row) => total + row.totalWorkingMinutes, 0);
  return res.json({
    month,
    today: today ? mapHistoryRow(today, now) : { dateString: todayDate, status: 'NOT_RECORDED', checkInTime: null, checkOutTime: null, totalWorkingMinutes: 0, workingHours: '0h 0m', verifications: [] },
    monthlyHistory,
    monthlyWorkingMinutes,
    monthlyWorkingHours: formatWorkingHours(monthlyWorkingMinutes),
    verificationLogs: monthlyHistory.flatMap(({ dateString, verifications }) => verifications.map((verification) => ({ dateString, ...verification }))),
  });
});

const getCompanyAttendance = asyncHandler(async (req, res) => {
  const date = req.query.date;
  const month = req.query.month;
  if (date && month) return validationError(res, 'Choose either a date or a month filter');
  if (date && !isValidDateString(date)) return validationError(res, 'Date must use YYYY-MM-DD format');
  if (month && !isValidMonth(month)) return validationError(res, 'Month must use YYYY-MM format');
  if (req.query.status && !attendanceStatuses.includes(req.query.status)) {
    return validationError(res, 'Attendance status filter is invalid');
  }
  if (req.query.teamId && !validUuid(req.query.teamId)) return validationError(res, 'Team ID is invalid');
  if (req.query.departmentId && !validUuid(req.query.departmentId)) return validationError(res, 'Department ID is invalid');
  if (req.query.search !== undefined && typeof req.query.search !== 'string') {
    return validationError(res, 'Search filter must be a string');
  }

  const selectedDate = date || (!month ? istDateString() : null);
  const range = month ? monthRange(month) : null;
  const teamWhere = {};
  if (req.user.role === 'TEAM_LEADER') teamWhere.leaderId = req.user.id;
  if (req.query.teamId) teamWhere.id = req.query.teamId;
  const userWhere = { role: 'EMPLOYEE' };
  if (req.query.departmentId) userWhere.departmentId = req.query.departmentId;
  if (Object.keys(teamWhere).length) userWhere.teamMembership = { team: { isActive: true, ...teamWhere } };
  if (req.query.search && req.query.search.trim()) {
    const search = req.query.search.trim();
    userWhere.OR = [
      { firstName: { contains: search, mode: 'insensitive' } },
      { lastName: { contains: search, mode: 'insensitive' } },
      { employeeId: { contains: search, mode: 'insensitive' } },
    ];
  }
  const where = {
    user: userWhere,
    ...(req.query.status ? { status: req.query.status } : {}),
    ...(selectedDate ? { dateString: selectedDate } : { dateString: { gte: range.start, lte: range.end } }),
  };
  const rows = await prisma.attendance.findMany({
    where,
    orderBy: [{ dateString: 'desc' }, { checkInTime: 'desc' }],
    include: {
      user: {
        select: {
          id: true,
          employeeId: true,
          firstName: true,
          lastName: true,
          email: true,
          department: { select: { id: true, name: true } },
          teamMembership: { select: { team: { select: { id: true, name: true } } } },
        },
      },
      verifications: { orderBy: { verifiedAt: 'asc' } },
    },
  });
  return res.json({
    filter: { date: selectedDate, month: month || null, status: req.query.status || null },
    attendance: rows.map(mapHistoryRow),
  });
});

module.exports = {
  checkIn,
  checkOut,
  deleteFace,
  enrollFace,
  enrollFaceForUser,
  getCompanyAttendance,
  getFaceStatus,
  getMyAttendance,
};
