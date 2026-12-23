const prisma = require('../config/prisma');
const { asyncHandler } = require('../utils/asyncHandler');

function validationError(res, message) {
  return res.status(400).json({ error: message });
}

function validUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseDate(value) {
  return new Date(`${value}T00:00:00.000Z`);
}

function validTime(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function dateOffset(dateString, days) {
  const date = parseDate(dateString);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const TN_GOVT_HOLIDAYS_2026 = [
  { name: "New Year's Day", date: '2026-01-01' },
  { name: 'Pongal', date: '2026-01-14' },
  { name: 'Thiruvalluvar Day', date: '2026-01-15' },
  { name: 'Uzhavar Thirunal', date: '2026-01-16' },
  { name: 'Republic Day', date: '2026-01-26' },
  { name: 'Tamil New Year', date: '2026-04-14' },
  { name: 'May Day', date: '2026-05-01' },
  { name: 'Independence Day', date: '2026-08-15' },
  { name: 'Gandhi Jayanti', date: '2026-10-02' },
  { name: 'Ayudha Pooja', date: '2026-10-19' },
  { name: 'Deepavali', date: '2026-11-08' },
  { name: 'Christmas', date: '2026-12-25' },
];

const getShifts = asyncHandler(async (_req, res) => {
  const shifts = await prisma.shift.findMany({
    orderBy: [{ isActive: 'desc' }, { startTime: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { employeeShifts: true } } },
  });
  return res.json(shifts);
});

const createShift = asyncHandler(async (req, res) => {
  const { name, startTime, endTime, graceMinutes = 0 } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100) {
    return validationError(res, 'Shift name is required and must be 100 characters or fewer');
  }
  if (!validTime(startTime) || !validTime(endTime) || endTime <= startTime) {
    return validationError(res, 'Shift times must use HH:mm and the end time must be later than the start time');
  }
  if (!Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > 240) {
    return validationError(res, 'Grace minutes must be a whole number between 0 and 240');
  }
  try {
    const shift = await prisma.$transaction(async (tx) => {
      const created = await tx.shift.create({
        data: { name: name.trim(), startTime, endTime, graceMinutes },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'CREATE_SHIFT',
          entityType: 'Shift',
          entityId: created.id,
          ipAddress: req.ip,
          metadata: { name: created.name, startTime, endTime, graceMinutes },
        },
      });
      return created;
    });
    return res.status(201).json(shift);
  } catch (error) {
    console.error('[adminController.createShift] Shift creation failed', error);
    if (error.code === 'P2002') return res.status(409).json({ error: 'A shift with this name already exists' });
    throw error;
  }
});

const assignShift = asyncHandler(async (req, res) => {
  const { shiftId, userIds, effectiveFrom, effectiveTo = null } = req.body || {};
  if (!validUuid(shiftId)) return validationError(res, 'Shift ID is invalid');
  if (!Array.isArray(userIds) || !userIds.length || userIds.length > 500 || !userIds.every(validUuid)) {
    return validationError(res, 'Select one or more valid employees');
  }
  if (new Set(userIds).size !== userIds.length) return validationError(res, 'An employee can only be selected once');
  if (!validDate(effectiveFrom) || (effectiveTo !== null && !validDate(effectiveTo))) {
    return validationError(res, 'Effective dates must use YYYY-MM-DD format');
  }
  if (effectiveTo && effectiveTo < effectiveFrom) return validationError(res, 'Effective-to date must not be before effective-from date');

  const shift = await prisma.shift.findFirst({ where: { id: shiftId, isActive: true }, select: { id: true, name: true } });
  if (!shift) return res.status(404).json({ error: 'Active shift not found' });
  const employees = await prisma.user.findMany({
    where: { id: { in: userIds }, role: 'EMPLOYEE', isActive: true },
    select: { id: true, employeeId: true },
  });
  if (employees.length !== userIds.length) return validationError(res, 'One or more selected employees are inactive or unavailable');

  const rangeEnd = parseDate(effectiveTo || '9999-12-31');
  const rangeStart = parseDate(effectiveFrom);
  const assignments = await prisma.employeeShift.findMany({
    where: {
      userId: { in: userIds },
      effectiveFrom: { lte: rangeEnd },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: rangeStart } }],
    },
    select: { userId: true, effectiveFrom: true, effectiveTo: true },
  });
  if (assignments.length) {
    const occupiedIds = new Set(assignments.map((assignment) => assignment.userId));
    const occupiedEmployees = employees.filter((employee) => occupiedIds.has(employee.id)).map((employee) => employee.employeeId);
    return res.status(409).json({
      error: `Existing shift assignments overlap for: ${occupiedEmployees.join(', ')}. End or remove the current assignment first.`,
    });
  }

  const created = await prisma.$transaction(async (tx) => {
    await tx.employeeShift.createMany({
      data: userIds.map((userId) => ({
        userId,
        shiftId,
        effectiveFrom: rangeStart,
        effectiveTo: effectiveTo ? parseDate(effectiveTo) : null,
      })),
    });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'ASSIGN_SHIFT',
        entityType: 'Shift',
        entityId: shiftId,
        ipAddress: req.ip,
        metadata: { shiftName: shift.name, employeeIds: employees.map(({ employeeId }) => employeeId), effectiveFrom, effectiveTo },
      },
    });
    return tx.employeeShift.findMany({
      where: { shiftId, userId: { in: userIds }, effectiveFrom: rangeStart },
      include: { user: { select: { id: true, employeeId: true, firstName: true, lastName: true } }, shift: true },
    });
  });
  return res.status(201).json(created);
});

const getHolidays = asyncHandler(async (_req, res) => {
  const holidays = await prisma.holiday.findMany({
    where: { isActive: true },
    orderBy: [{ date: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, date: true, type: true, description: true },
  });
  return res.json(holidays);
});

const createHoliday = asyncHandler(async (req, res) => {
  const { name, date, type = 'COMPANY', description } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
    return validationError(res, 'Holiday name is required and must be 120 characters or fewer');
  }
  if (!validDate(date)) return validationError(res, 'Holiday date must use YYYY-MM-DD format');
  if (!['GOVT', 'COMPANY'].includes(type)) return validationError(res, 'Holiday type must be GOVT or COMPANY');
  if (description !== undefined && description !== null && typeof description !== 'string') {
    return validationError(res, 'Holiday description must be text');
  }
  try {
    const holiday = await prisma.$transaction(async (tx) => {
      const created = await tx.holiday.create({
        data: {
          name: name.trim(),
          date: parseDate(date),
          type,
          description: description ? description.trim() : null,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'CREATE_HOLIDAY',
          entityType: 'Holiday',
          entityId: created.id,
          ipAddress: req.ip,
          metadata: { name: created.name, date, type },
        },
      });
      return created;
    });
    return res.status(201).json(holiday);
  } catch (error) {
    console.error('[adminController.createHoliday] Holiday creation failed', error);
    if (error.code === 'P2002') return res.status(409).json({ error: 'This holiday already exists' });
    throw error;
  }
});

const seedTnGovtHolidays = asyncHandler(async (req, res) => {
  const holidays = await prisma.$transaction(async (tx) => {
    const seeded = [];
    for (const holiday of TN_GOVT_HOLIDAYS_2026) {
      seeded.push(await tx.holiday.upsert({
        where: { name_date: { name: holiday.name, date: parseDate(holiday.date) } },
        update: { type: 'GOVT', isActive: true },
        create: { ...holiday, date: parseDate(holiday.date), type: 'GOVT' },
      }));
    }
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'SEED_TN_GOVT_HOLIDAYS',
        entityType: 'Holiday',
        ipAddress: req.ip,
        metadata: { year: 2026, count: seeded.length },
      },
    });
    return seeded;
  });
  return res.json({ message: 'Tamil Nadu government holidays for 2026 are loaded', count: holidays.length });
});

const deleteHoliday = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.id)) return validationError(res, 'Holiday ID is invalid');
  const holiday = await prisma.holiday.findFirst({ where: { id: req.params.id, isActive: true } });
  if (!holiday) return res.status(404).json({ error: 'Holiday not found' });
  await prisma.$transaction(async (tx) => {
    await tx.holiday.update({ where: { id: holiday.id }, data: { isActive: false } });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'DELETE_HOLIDAY',
        entityType: 'Holiday',
        entityId: holiday.id,
        ipAddress: req.ip,
        metadata: { name: holiday.name, date: holiday.date.toISOString().slice(0, 10) },
      },
    });
  });
  return res.json({ message: 'Holiday removed from the calendar' });
});

const getWeeklyOffs = asyncHandler(async (_req, res) => {
  const weeklyOffs = await prisma.weeklyOff.findMany({
    where: { isActive: true },
    orderBy: [{ departmentId: 'asc' }, { dayOfWeek: 'asc' }],
    include: { department: { select: { id: true, name: true } } },
  });
  return res.json(weeklyOffs);
});

const updateWeeklyOffs = asyncHandler(async (req, res) => {
  const { daysOfWeek, departmentId = null } = req.body || {};
  if (!Array.isArray(daysOfWeek) || !daysOfWeek.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) {
    return validationError(res, 'daysOfWeek must contain weekday numbers from 0 (Sunday) to 6 (Saturday)');
  }
  if (new Set(daysOfWeek).size !== daysOfWeek.length) return validationError(res, 'Each weekday may only be selected once');
  if (departmentId !== null && !validUuid(departmentId)) return validationError(res, 'Department ID is invalid');
  if (departmentId && !(await prisma.department.findFirst({ where: { id: departmentId, isActive: true }, select: { id: true } }))) {
    return res.status(404).json({ error: 'Department not found' });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.weeklyOff.findMany({ where: { departmentId } });
    for (const weeklyOff of existing) {
      await tx.weeklyOff.update({
        where: { id: weeklyOff.id },
        data: { isActive: daysOfWeek.includes(weeklyOff.dayOfWeek) },
      });
    }
    const knownDays = new Set(existing.map((weeklyOff) => weeklyOff.dayOfWeek));
    const missingDays = daysOfWeek.filter((day) => !knownDays.has(day));
    if (missingDays.length) {
      await tx.weeklyOff.createMany({ data: missingDays.map((dayOfWeek) => ({ dayOfWeek, departmentId, isActive: true })) });
    }
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'UPDATE_WEEKLY_OFFS',
        entityType: 'WeeklyOff',
        ipAddress: req.ip,
        metadata: { daysOfWeek, departmentId },
      },
    });
    return tx.weeklyOff.findMany({
      where: { departmentId, isActive: true },
      orderBy: { dayOfWeek: 'asc' },
      include: { department: { select: { id: true, name: true } } },
    });
  });
  return res.json(updated);
});

const getAuditLogs = asyncHandler(async (req, res) => {
  const { action, user, from, to } = req.query;
  if (action !== undefined && (typeof action !== 'string' || action.length > 120)) return validationError(res, 'Action filter is invalid');
  if (user !== undefined && (typeof user !== 'string' || user.length > 255)) return validationError(res, 'User filter is invalid');
  if (from && !validDate(from)) return validationError(res, 'From date must use YYYY-MM-DD format');
  if (to && !validDate(to)) return validationError(res, 'To date must use YYYY-MM-DD format');
  if (from && to && from > to) return validationError(res, 'From date must not be after to date');

  const where = {
    ...(action ? { action: { contains: action.trim(), mode: 'insensitive' } } : {}),
    ...(from || to ? {
      createdAt: {
        ...(from ? { gte: parseDate(from) } : {}),
        ...(to ? { lt: parseDate(dateOffset(to, 1)) } : {}),
      },
    } : {}),
    ...(user ? {
      actor: {
        OR: [
          { employeeId: { contains: user.trim(), mode: 'insensitive' } },
          { email: { contains: user.trim(), mode: 'insensitive' } },
          { firstName: { contains: user.trim(), mode: 'insensitive' } },
          { lastName: { contains: user.trim(), mode: 'insensitive' } },
        ],
      },
    } : {}),
  };
  const logs = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      actor: { select: { id: true, employeeId: true, firstName: true, lastName: true, email: true, role: true } },
    },
  });
  return res.json({ logs, limit: 200 });
});

module.exports = {
  assignShift,
  createHoliday,
  createShift,
  deleteHoliday,
  getAuditLogs,
  getHolidays,
  getShifts,
  getWeeklyOffs,
  seedTnGovtHolidays,
  updateWeeklyOffs,
};
