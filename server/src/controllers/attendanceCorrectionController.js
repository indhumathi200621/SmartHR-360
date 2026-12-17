const prisma = require('../config/prisma');
const { asyncHandler } = require('../utils/asyncHandler');

const IST_OFFSET_MINUTES = 330;

function validationError(res, message) {
  return res.status(400).json({ error: message });
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function asIstDate(date, time) {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - IST_OFFSET_MINUTES * 60000);
}

function istTimeMinutes(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  return values.hour * 60 + values.minute;
}

function parseTimeMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value || '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

async function activeTeamForUser(tx, userId) {
  return tx.teamMember.findFirst({
    where: { userId, team: { isActive: true } },
    select: { team: { select: { id: true, leaderId: true, name: true } } },
  });
}

function correctionInclude() {
  return {
    attendance: { select: { id: true, dateString: true, checkInTime: true, checkOutTime: true, totalWorkingMinutes: true, status: true } },
    requester: { select: { id: true, employeeId: true, firstName: true, lastName: true, email: true, teamMembership: { select: { team: { select: { id: true, name: true, leaderId: true } } } } } },
    reviewer: { select: { id: true, firstName: true, lastName: true, role: true } },
  };
}

const createAttendanceCorrection = asyncHandler(async (req, res) => {
  const { date, requestedCheckIn, requestedCheckOut, reason } = req.body || {};
  if (!validDate(date)) return validationError(res, 'Date must use YYYY-MM-DD format');
  if (date > new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())) {
    return validationError(res, 'Future attendance corrections are not allowed');
  }
  if (!requestedCheckIn && !requestedCheckOut) return validationError(res, 'Provide a requested check-in time, check-out time, or both');
  if (requestedCheckIn && !validTime(requestedCheckIn)) return validationError(res, 'Check-in time must use HH:mm');
  if (requestedCheckOut && !validTime(requestedCheckOut)) return validationError(res, 'Check-out time must use HH:mm');
  if (requestedCheckIn && requestedCheckOut && requestedCheckOut <= requestedCheckIn) {
    return validationError(res, 'Requested check-out must be later than requested check-in');
  }
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 2000) {
    return validationError(res, 'A reason of up to 2,000 characters is required');
  }

  const correction = await prisma.$transaction(async (tx) => {
    const activeCorrection = await tx.attendanceCorrection.findFirst({
      where: {
        requesterId: req.user.id,
        OR: [{ dateString: date }, { attendance: { dateString: date } }],
        status: { in: ['PENDING', 'TL_RECOMMENDED'] },
      },
      select: { id: true },
    });
    if (activeCorrection) {
      const error = new Error('An attendance correction for this date is already awaiting review');
      error.status = 400;
      throw error;
    }
    const created = await tx.attendanceCorrection.create({
      data: {
        requesterId: req.user.id,
        dateString: date,
        requestedCheckIn: requestedCheckIn ? asIstDate(date, requestedCheckIn) : null,
        requestedCheckOut: requestedCheckOut ? asIstDate(date, requestedCheckOut) : null,
        reason: reason.trim(),
      },
      include: correctionInclude(),
    });
    const team = await activeTeamForUser(tx, req.user.id);
    const hr = team ? null : await tx.user.findFirst({ where: { role: 'HR_MANAGER', isActive: true }, select: { id: true } });
    const recipientId = team?.team.leaderId || hr?.id;
    if (recipientId) {
      await tx.notification.create({
        data: {
          userId: recipientId,
          type: 'ATTENDANCE',
          title: 'Attendance correction for review',
          message: `${req.user.employeeId} submitted a correction for ${date}.`,
        },
      });
    }
    await tx.auditLog.create({
      data: { actorId: req.user.id, action: 'SUBMIT_ATTENDANCE_CORRECTION', entityType: 'AttendanceCorrection', entityId: created.id, ipAddress: req.ip },
    });
    return created;
  });
  return res.status(201).json(correction);
});

const getAttendanceCorrections = asyncHandler(async (req, res) => {
  let where = {};
  if (req.user.role === 'EMPLOYEE') {
    where.requesterId = req.user.id;
  } else if (req.user.role === 'TEAM_LEADER') {
    where.requester = { teamMembership: { team: { leaderId: req.user.id, isActive: true } } };
  }
  const corrections = await prisma.attendanceCorrection.findMany({
    where,
    orderBy: { requestedAt: 'desc' },
    include: correctionInclude(),
  });
  return res.json(corrections);
});

const reviewAttendanceCorrection = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.id)) return validationError(res, 'Attendance correction ID is invalid');
  const { action, remarks } = req.body || {};
  if (!['RECOMMENDED', 'APPROVED', 'REJECTED'].includes(action)) return validationError(res, 'Choose recommend, approve, or reject');
  if (typeof remarks !== 'string' || !remarks.trim()) return validationError(res, 'Review remarks are required');
  if (req.user.role === 'TEAM_LEADER' && action === 'APPROVED') {
    return validationError(res, 'Team Leaders may recommend or reject; HR makes the final decision');
  }
  if (req.user.role === 'HR_MANAGER' && action === 'RECOMMENDED') {
    return validationError(res, 'HR must approve or reject attendance corrections');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const correction = await tx.attendanceCorrection.findUnique({
      where: { id: req.params.id },
      include: { attendance: true, requester: { select: { id: true, employeeId: true } } },
    });
    if (!correction) {
      const error = new Error('Attendance correction not found');
      error.status = 404;
      throw error;
    }
    const membership = await activeTeamForUser(tx, correction.requesterId);
    if (req.user.role === 'TEAM_LEADER') {
      if (!membership || membership.team.leaderId !== req.user.id) {
        const error = new Error('You can only review corrections from your assigned team members');
        error.status = 403;
        throw error;
      }
      if (correction.status !== 'PENDING') {
        const error = new Error('This correction is no longer awaiting Team Leader review');
        error.status = 400;
        throw error;
      }
    } else {
      const expectedStatus = membership ? 'TL_RECOMMENDED' : 'PENDING';
      if (correction.status !== expectedStatus) {
        const error = new Error(membership
          ? 'Team Leader recommendation is required before HR can make a final decision'
          : 'This correction is not awaiting HR review');
        error.status = 400;
        throw error;
      }
    }

    let status;
    if (req.user.role === 'TEAM_LEADER') status = action === 'RECOMMENDED' ? 'TL_RECOMMENDED' : 'REJECTED';
    else status = action;
    const correctionDate = correction.dateString || correction.attendance?.dateString;
    if (!correctionDate) throw new Error('Attendance correction has no associated date');
    const saved = await tx.attendanceCorrection.update({
      where: { id: correction.id },
      data: { status, reviewerId: req.user.id, reviewerRemarks: remarks.trim(), reviewedAt: new Date() },
    });

    if (req.user.role === 'HR_MANAGER' && action === 'APPROVED') {
      const currentAttendance = await tx.attendance.findUnique({
        where: { userId_dateString: { userId: correction.requesterId, dateString: correctionDate } },
      });
      const checkInTime = correction.requestedCheckIn || currentAttendance?.checkInTime;
      const checkOutTime = correction.requestedCheckOut || currentAttendance?.checkOutTime;
      if (!checkInTime || !checkOutTime || checkOutTime <= checkInTime) {
        const error = new Error('Both valid check-in and check-out times are required before approving this correction');
        error.status = 400;
        throw error;
      }
      const attendance = await tx.attendance.upsert({
        where: { userId_dateString: { userId: correction.requesterId, dateString: correctionDate } },
        update: {},
        create: { userId: correction.requesterId, dateString: correctionDate, status: 'ABSENT' },
      });
      const totalWorkingMinutes = Math.round((checkOutTime.getTime() - checkInTime.getTime()) / 60000);
      const shiftAssignment = await tx.employeeShift.findFirst({
        where: {
          userId: correction.requesterId,
          effectiveFrom: { lte: new Date(`${correctionDate}T00:00:00.000Z`) },
          OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(`${correctionDate}T00:00:00.000Z`) } }],
          shift: { isActive: true },
        },
        orderBy: { effectiveFrom: 'desc' },
        select: { shift: { select: { startTime: true, endTime: true, graceMinutes: true } } },
      });
      const shift = shiftAssignment?.shift || await tx.shift.findFirst({
        where: { name: 'General Shift', isActive: true },
        select: { startTime: true, endTime: true, graceMinutes: true },
      }) || { startTime: '09:30', endTime: '18:30', graceMinutes: 15 };
      let attendanceStatus = totalWorkingMinutes < 120
        ? 'ABSENT'
        : totalWorkingMinutes < 300
          ? 'HALF_DAY'
          : (istTimeMinutes(checkInTime) > (parseTimeMinutes(shift.startTime) + shift.graceMinutes) ? 'LATE' : 'PRESENT');
      const shiftEnd = parseTimeMinutes(shift.endTime);
      const checkoutMinutes = istTimeMinutes(checkOutTime);
      const earlyDepartureNote = totalWorkingMinutes >= 300 && checkoutMinutes < shiftEnd
        ? `Approved attendance correction records departure ${shiftEnd - checkoutMinutes} minutes before shift end.`
        : null;
      await tx.attendance.update({
        where: { id: attendance.id },
        data: { checkInTime, checkOutTime, totalWorkingMinutes, status: attendanceStatus, earlyDepartureNote },
      });
      await tx.attendanceCorrection.update({
        where: { id: correction.id },
        data: { attendanceId: attendance.id },
      });
    }
    await tx.notification.create({
      data: {
        userId: correction.requesterId,
        type: 'ATTENDANCE',
        title: `Attendance correction ${status.toLowerCase().replaceAll('_', ' ')}`,
        message: req.user.role === 'TEAM_LEADER' && action === 'RECOMMENDED'
          ? `Your Team Leader recommended your attendance correction for ${correctionDate}.`
          : `Your attendance correction for ${correctionDate} was ${status.toLowerCase().replaceAll('_', ' ')}: ${remarks.trim()}`,
      },
    });
    if (req.user.role === 'TEAM_LEADER' && action === 'RECOMMENDED') {
      const hr = await tx.user.findFirst({ where: { role: 'HR_MANAGER', isActive: true }, select: { id: true } });
      if (hr) {
        await tx.notification.create({
          data: {
            userId: hr.id,
            type: 'ATTENDANCE',
            title: 'Attendance correction needs final review',
            message: `A correction for ${correctionDate} was recommended by the Team Leader.`,
          },
        });
      }
    }
    await tx.auditLog.create({
      data: { actorId: req.user.id, action: `${req.user.role}_${action}_ATTENDANCE_CORRECTION`, entityType: 'AttendanceCorrection', entityId: correction.id, ipAddress: req.ip },
    });
    return saved;
  });
  return res.json(updated);
});

module.exports = {
  createAttendanceCorrection,
  getAttendanceCorrections,
  reviewAttendanceCorrection,
};
