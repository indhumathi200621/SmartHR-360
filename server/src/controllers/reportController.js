const prisma = require('../config/prisma');
const { asyncHandler } = require('../utils/asyncHandler');

const IST = 'Asia/Kolkata';
const reportTypes = ['daily', 'monthly', 'late', 'absent', 'leave', 'corrections', 'gps-failures', 'face-failures', 'attendance-percentage'];
const countableAttendance = ['PRESENT', 'LATE', 'HALF_DAY'];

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

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function daysBetween(from, to) {
  return Math.round((new Date(`${to}T00:00:00.000Z`) - new Date(`${from}T00:00:00.000Z`)) / 86400000);
}

function dateList(from, to) {
  return Array.from({ length: daysBetween(from, to) + 1 }, (_value, index) => {
    const date = new Date(`${from}T12:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

function dateString(date) {
  return date.toISOString().slice(0, 10);
}

function clampLeaveDays(request, from, to) {
  const start = request.startDate.toISOString().slice(0, 10);
  const end = request.endDate.toISOString().slice(0, 10);
  const clippedStart = start < from ? from : start;
  const clippedEnd = end > to ? to : end;
  if (clippedEnd < clippedStart) return 0;
  if (request.duration === 'HALF_DAY') return 0.5;
  return daysBetween(clippedStart, clippedEnd) + 1;
}

function memberFilterForUser(userWhere, teamIds, departmentId) {
  const where = { role: 'EMPLOYEE', isActive: true, ...userWhere };
  if (departmentId) where.departmentId = departmentId;
  if (teamIds) {
    where.teamMembership = { team: { id: { in: teamIds }, isActive: true } };
  }
  return where;
}

async function getReportUsers(req, teamId, departmentId) {
  let teamIds = null;
  if (req.user.role === 'TEAM_LEADER') {
    const teams = await prisma.team.findMany({
      where: { leaderId: req.user.id, isActive: true },
      select: { id: true },
    });
    teamIds = teams.map(({ id }) => id);
    if (teamId && !teamIds.includes(teamId)) {
      const error = new Error('You can only report on teams you lead');
      error.status = 403;
      throw error;
    }
    if (teamId) teamIds = [teamId];
    if (!teamIds.length) return [];
  } else if (teamId) {
    teamIds = [teamId];
  }

  return prisma.user.findMany({
    where: memberFilterForUser({}, teamIds, departmentId),
    orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    select: {
      id: true,
      employeeId: true,
      firstName: true,
      lastName: true,
      email: true,
      departmentId: true,
      department: { select: { id: true, name: true } },
      teamMembership: { select: { team: { select: { id: true, name: true } } } },
    },
  });
}

function monthKey(date) {
  return date.slice(0, 7);
}

function monthLabel(value) {
  const [year, month] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: IST })
    .format(new Date(Date.UTC(year, month - 1, 1, 12)));
}

function hasDayOff(user, date, holidayKeys, weeklyOffs) {
  if (holidayKeys.has(date)) return true;
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return weeklyOffs.some((weeklyOff) => weeklyOff.dayOfWeek === weekday &&
    (weeklyOff.departmentId === null || weeklyOff.departmentId === user.departmentId));
}

function getDayAttendanceAmounts(attendance, approvedLeave) {
  let scheduledWorkDays = 1 - Math.min(1, approvedLeave);
  let attendedDays = 0;
  let leaveDays = approvedLeave;
  if (attendance?.status === 'PRESENT' || attendance?.status === 'LATE') {
    attendedDays = Math.min(1, scheduledWorkDays);
  } else if (attendance?.status === 'HALF_DAY') {
    attendedDays = Math.min(0.5, scheduledWorkDays);
  } else if (attendance?.status === 'ON_LEAVE' && approvedLeave === 0) {
    scheduledWorkDays = 0;
    leaveDays = 1;
  }
  return {
    scheduledWorkDays,
    attendedDays,
    leaveDays,
    absentDays: Math.max(0, scheduledWorkDays - attendedDays),
  };
}

function employeeMetrics(user, dates, attendanceByDate, leaveRequests, holidayKeys, weeklyOffs, today) {
  const attendanceMap = new Map(attendanceByDate.map((row) => [row.dateString, row]));
  const approvedLeaveByDate = new Map();
  let leaveDays = 0;
  let pendingLeaveDays = 0;
  for (const request of leaveRequests) {
    const requested = clampLeaveDays(request, dates[0], dates[dates.length - 1]);
    if (request.status === 'APPROVED') leaveDays += requested;
    if (request.status === 'PENDING' || request.status === 'TL_RECOMMENDED') pendingLeaveDays += requested;
    if (request.status === 'APPROVED') {
      for (const date of dates) {
        if (date < request.startDate.toISOString().slice(0, 10) || date > request.endDate.toISOString().slice(0, 10)) continue;
        const dayFraction = request.duration === 'HALF_DAY' ? 0.5 : 1;
        approvedLeaveByDate.set(date, Math.min(1, (approvedLeaveByDate.get(date) || 0) + dayFraction));
      }
    }
  }

  let scheduledWorkDays = 0;
  let attendedDays = 0;
  let lateDays = 0;
  let absentDays = 0;
  let onLeaveDays = 0;
  let workingMinutes = 0;
  const attendanceRows = [];
  for (const date of dates) {
    if (date > today || hasDayOff(user, date, holidayKeys, weeklyOffs)) continue;
    const attendance = attendanceMap.get(date);
    const approvedLeave = approvedLeaveByDate.get(date) || 0;
    const dayAmounts = getDayAttendanceAmounts(attendance, approvedLeave);
    scheduledWorkDays += dayAmounts.scheduledWorkDays;
    attendedDays += dayAmounts.attendedDays;
    absentDays += dayAmounts.absentDays;
    onLeaveDays += dayAmounts.leaveDays;
    if (attendance) {
      attendanceRows.push({ ...attendance, employee: user });
      if (attendance.status === 'LATE') lateDays += 1;
      workingMinutes += attendance.totalWorkingMinutes || 0;
    }
  }
  const attendancePercentage = scheduledWorkDays > 0
    ? Math.round((attendedDays / scheduledWorkDays) * 1000) / 10
    : null;
  return {
    userId: user.id,
    employeeId: user.employeeId,
    name: `${user.firstName} ${user.lastName}`,
    email: user.email,
    department: user.department?.name || '—',
    team: user.teamMembership?.team?.name || '—',
    scheduledWorkDays: Math.max(0, scheduledWorkDays),
    attendedDays: Math.round(attendedDays * 10) / 10,
    lateDays,
    absentDays: Math.max(0, absentDays),
    leaveDays: Math.round(onLeaveDays * 10) / 10,
    pendingLeaveDays: Math.round(pendingLeaveDays * 10) / 10,
    workingMinutes,
    attendancePercentage,
    attendanceRows,
  };
}

function monthMetricsForUsers(users, dates, attendanceRows, leaveByUser, holidayKeys, weeklyOffs, today) {
  const keys = [...new Set(dates.map(monthKey))];
  return keys.map((key) => {
    const monthDates = dates.filter((date) => monthKey(date) === key);
    let scheduled = 0;
    let attended = 0;
    let late = 0;
    let absent = 0;
    for (const user of users) {
      const rows = attendanceRows.filter((row) => row.userId === user.id && monthKey(row.dateString) === key);
      const metrics = employeeMetrics(
        user,
        monthDates,
        rows,
        leaveByUser.get(user.id) || [],
        holidayKeys,
        weeklyOffs,
        today,
      );
      scheduled += metrics.scheduledWorkDays;
      attended += metrics.attendedDays;
      late += metrics.lateDays;
      absent += metrics.absentDays;
    }
    return {
      month: key,
      label: monthLabel(key),
      scheduledWorkDays: scheduled,
      attendedDays: Math.round(attended * 10) / 10,
      lateDays: late,
      absentDays: absent,
      attendancePercentage: scheduled ? Math.round((attended / scheduled) * 1000) / 10 : 0,
    };
  });
}

function reportRows(type, users, attendanceRows, leaveRequests, corrections, verifications, metrics, monthly) {
  if (type === 'leave') {
    return leaveRequests.map((request) => ({
      employeeId: request.user.employeeId,
      employee: `${request.user.firstName} ${request.user.lastName}`,
      leaveType: request.leaveType.name,
      startDate: request.startDate.toISOString().slice(0, 10),
      endDate: request.endDate.toISOString().slice(0, 10),
      duration: request.duration,
      days: clampLeaveDays(request, request.startDate.toISOString().slice(0, 10), request.endDate.toISOString().slice(0, 10)),
      status: request.status,
      reason: request.reason,
    }));
  }
  if (type === 'corrections') {
    return corrections.map((correction) => ({
      employeeId: correction.requester.employeeId,
      employee: `${correction.requester.firstName} ${correction.requester.lastName}`,
      date: correction.dateString,
      requestedCheckIn: correction.requestedCheckIn?.toISOString() || '',
      requestedCheckOut: correction.requestedCheckOut?.toISOString() || '',
      status: correction.status,
      reason: correction.reason,
      reviewerRemarks: correction.reviewerRemarks || '',
    }));
  }
  if (type === 'gps-failures' || type === 'face-failures') {
    return verifications.map((verification) => ({
      employeeId: verification.attendance.user.employeeId,
      employee: `${verification.attendance.user.firstName} ${verification.attendance.user.lastName}`,
      date: verification.attendance.dateString,
      verificationType: verification.type,
      verifiedAt: verification.verifiedAt.toISOString(),
      gpsPassed: verification.gpsPassed,
      facePassed: verification.facePassed,
      accuracyMeters: verification.accuracyMeters ?? '',
      distanceMeters: verification.distanceMeters ?? '',
      faceMatchScore: verification.faceMatchScore ?? '',
      failureReason: verification.failureReason || '',
    }));
  }
  if (type === 'absent') {
    const rows = [];
    for (const employee of metrics) {
      for (const absent of employee.absentDates) rows.push({
        employeeId: employee.employeeId,
        employee: employee.name,
        department: employee.department,
        team: employee.team,
        date: absent.date,
        absentDays: absent.days,
        status: 'ABSENT',
      });
    }
    return rows;
  }
  if (type === 'late') {
    return attendanceRows.filter((row) => row.status === 'LATE').map((row) => ({
      employeeId: row.user.employeeId,
      employee: `${row.user.firstName} ${row.user.lastName}`,
      date: row.dateString,
      checkIn: row.checkInTime?.toISOString() || '',
      status: row.status,
      workingMinutes: row.totalWorkingMinutes,
    }));
  }
  if (type === 'daily') {
    return attendanceRows.map((row) => ({
      employeeId: row.user.employeeId,
      employee: `${row.user.firstName} ${row.user.lastName}`,
      department: row.user.department?.name || '—',
      team: row.user.teamMembership?.team?.name || '—',
      date: row.dateString,
      checkIn: row.checkInTime?.toISOString() || '',
      checkOut: row.checkOutTime?.toISOString() || '',
      status: row.status,
      workingMinutes: row.totalWorkingMinutes,
    }));
  }
  if (type === 'monthly') return monthly;
  return metrics.map((employee) => ({
    employeeId: employee.employeeId,
    employee: employee.name,
    department: employee.department,
    team: employee.team,
    scheduledWorkDays: employee.scheduledWorkDays,
    attendedDays: employee.attendedDays,
    lateDays: employee.lateDays,
    absentDays: employee.absentDays,
    leaveDays: employee.leaveDays,
    attendancePercentage: employee.attendancePercentage ?? '',
    workingMinutes: employee.workingMinutes,
  }));
}

function csvEscape(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

function toCsv(rows) {
  if (!rows.length) return 'No records\r\n';
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return `\uFEFF${headers.map(csvEscape).join(',')}\r\n${rows.map((row) => headers.map((header) => csvEscape(row[header])).join(',')).join('\r\n')}\r\n`;
}

async function buildReport(req, filters) {
  const { from, to, type, teamId, departmentId } = filters;
  const users = await getReportUsers(req, teamId, departmentId);
  const dates = dateList(from, to);
  const today = istDateString();
  const userIds = users.map(({ id }) => id);
  const userDateRange = { gte: from, lte: to };
  if (!userIds.length) {
    return {
      filters,
      totals: { employees: 0, scheduledWorkDays: 0, attendedDays: 0, lateDays: 0, absentDays: 0, leaveDays: 0, attendancePercentage: 0, corrections: 0, gpsFailures: 0, faceFailures: 0 },
      employees: [],
      monthly: [],
      rows: [],
    };
  }

  const departments = [...new Set(users.map((user) => user.departmentId).filter(Boolean))];
  const [attendance, leaveRequests, corrections, verifications, holidays, weeklyOffs] = await Promise.all([
    prisma.attendance.findMany({
      where: { userId: { in: userIds }, dateString: userDateRange },
      orderBy: { dateString: 'asc' },
      include: { user: { select: { employeeId: true, firstName: true, lastName: true, department: { select: { name: true } }, teamMembership: { select: { team: { select: { name: true } } } } } } },
    }),
    prisma.leaveRequest.findMany({
      where: {
        userId: { in: userIds },
        startDate: { lte: new Date(`${to}T00:00:00.000Z`) },
        endDate: { gte: new Date(`${from}T00:00:00.000Z`) },
      },
      include: { user: { select: { employeeId: true, firstName: true, lastName: true } }, leaveType: { select: { name: true } } },
      orderBy: { startDate: 'asc' },
    }),
    prisma.attendanceCorrection.findMany({
      where: { requesterId: { in: userIds }, dateString: userDateRange },
      include: { requester: { select: { employeeId: true, firstName: true, lastName: true } } },
      orderBy: { requestedAt: 'desc' },
    }),
    prisma.attendanceVerification.findMany({
      where: {
        attendance: {
          userId: { in: userIds },
          dateString: userDateRange,
        },
        OR: [{ gpsPassed: false }, { facePassed: false }],
      },
      include: {
        attendance: {
          select: {
            dateString: true,
            userId: true,
            user: { select: { employeeId: true, firstName: true, lastName: true } },
          },
        },
      },
      orderBy: { verifiedAt: 'desc' },
    }),
    prisma.holiday.findMany({
      where: { isActive: true, date: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) } },
      select: { date: true },
    }),
    prisma.weeklyOff.findMany({
      where: {
        isActive: true,
        OR: [{ departmentId: null }, { departmentId: { in: departments } }],
      },
      select: { dayOfWeek: true, departmentId: true },
    }),
  ]);
  const holidayKeys = new Set(holidays.map(({ date }) => dateString(date)));
  const leaveByUser = new Map(users.map((user) => [user.id, []]));
  for (const request of leaveRequests) leaveByUser.get(request.userId)?.push(request);
  const attendanceByUser = new Map(users.map((user) => [user.id, []]));
  for (const row of attendance) attendanceByUser.get(row.userId)?.push(row);
  const correctionCounts = new Map(users.map((user) => [user.id, 0]));
  for (const correction of corrections) correctionCounts.set(correction.requesterId, (correctionCounts.get(correction.requesterId) || 0) + 1);
  const gpsFailureCounts = new Map(users.map((user) => [user.id, 0]));
  const faceFailureCounts = new Map(users.map((user) => [user.id, 0]));
  for (const verification of verifications) {
    const userId = verification.attendance.userId;
    if (!verification.gpsPassed) gpsFailureCounts.set(userId, (gpsFailureCounts.get(userId) || 0) + 1);
    if (verification.facePassed === false) faceFailureCounts.set(userId, (faceFailureCounts.get(userId) || 0) + 1);
  }

  const metrics = users.map((user) => {
    const data = employeeMetrics(user, dates, attendanceByUser.get(user.id) || [], leaveByUser.get(user.id) || [], holidayKeys, weeklyOffs, today);
    const absentDates = [];
    for (const date of dates) {
      if (date > today || hasDayOff(user, date, holidayKeys, weeklyOffs)) continue;
      const attendanceForDay = (attendanceByUser.get(user.id) || []).find((row) => row.dateString === date);
      const approvedLeave = (leaveByUser.get(user.id) || [])
        .filter((request) => request.status === 'APPROVED' &&
          request.startDate.toISOString().slice(0, 10) <= date &&
          request.endDate.toISOString().slice(0, 10) >= date)
        .reduce((sum, request) => sum + (request.duration === 'HALF_DAY' ? 0.5 : 1), 0);
      const { absentDays } = getDayAttendanceAmounts(attendanceForDay, approvedLeave);
      if (absentDays > 0) absentDates.push({ date, days: absentDays });
    }
    return {
      ...data,
      absentDates,
      correctionsCount: correctionCounts.get(user.id) || 0,
      gpsFailures: gpsFailureCounts.get(user.id) || 0,
      faceFailures: faceFailureCounts.get(user.id) || 0,
    };
  });
  const employeeMap = new Map(users.map((user) => [user.id, user]));
  const monthly = monthMetricsForUsers(users, dates, attendance, leaveByUser, holidayKeys, weeklyOffs, today);
  const totals = metrics.reduce((sum, item) => ({
    employees: sum.employees + 1,
    scheduledWorkDays: sum.scheduledWorkDays + item.scheduledWorkDays,
    attendedDays: sum.attendedDays + item.attendedDays,
    lateDays: sum.lateDays + item.lateDays,
    absentDays: sum.absentDays + item.absentDays,
    leaveDays: sum.leaveDays + item.leaveDays,
    corrections: sum.corrections + item.correctionsCount,
    gpsFailures: sum.gpsFailures + item.gpsFailures,
    faceFailures: sum.faceFailures + item.faceFailures,
  }), { employees: 0, scheduledWorkDays: 0, attendedDays: 0, lateDays: 0, absentDays: 0, leaveDays: 0, corrections: 0, gpsFailures: 0, faceFailures: 0 });
  totals.attendancePercentage = totals.scheduledWorkDays
    ? Math.round((totals.attendedDays / totals.scheduledWorkDays) * 1000) / 10
    : 0;

  const reportAttendance = attendance.map((row) => ({ ...row, user: { ...row.user, ...employeeMap.get(row.userId) } }));
  const selectedVerifications = type === 'gps-failures'
    ? verifications.filter((item) => !item.gpsPassed)
    : type === 'face-failures'
      ? verifications.filter((item) => item.facePassed === false)
      : verifications;
  const rows = reportRows(type, users, reportAttendance, leaveRequests, corrections, selectedVerifications, metrics, monthly);
  return {
    filters,
    totals,
    monthly,
    employees: metrics.map(({ attendanceRows: _attendanceRows, absentDates: _absentDates, ...employee }) => employee),
    rows,
  };
}

function getFilters(req, res) {
  const today = istDateString();
  const from = req.query.from || `${today.slice(0, 7)}-01`;
  const to = req.query.to || today;
  const type = req.query.type || 'daily';
  const { teamId, departmentId } = req.query;
  if (!validDate(from) || !validDate(to)) {
    validationError(res, 'Date filters must use YYYY-MM-DD format');
    return null;
  }
  if (from > to) {
    validationError(res, 'From date must not be after to date');
    return null;
  }
  if (daysBetween(from, to) > 3660) {
    validationError(res, 'Report date range cannot exceed 10 years');
    return null;
  }
  if (!reportTypes.includes(type)) {
    validationError(res, `Report type must be one of: ${reportTypes.join(', ')}`);
    return null;
  }
  if (teamId && !validUuid(teamId)) {
    validationError(res, 'Team ID is invalid');
    return null;
  }
  if (departmentId && !validUuid(departmentId)) {
    validationError(res, 'Department ID is invalid');
    return null;
  }
  return { from, to, type, teamId: teamId || null, departmentId: departmentId || null };
}

const getReportSummary = asyncHandler(async (req, res) => {
  const filters = getFilters(req, res);
  if (!filters) return undefined;
  const report = await buildReport(req, filters);
  return res.json(report);
});

const exportReportCsv = asyncHandler(async (req, res) => {
  const filters = getFilters(req, res);
  if (!filters) return undefined;
  const report = await buildReport(req, filters);
  const csv = toCsv(report.rows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="smarthr-${filters.type}-${filters.from}-${filters.to}.csv"`);
  return res.send(csv);
});

module.exports = { exportReportCsv, getReportSummary };
