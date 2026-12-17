const prisma = require('../config/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { deleteLeaveDocument, parseLeaveDocument, saveLeaveDocument } = require('../utils/privateDocumentUtils');

const currentYear = () => Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));
const validUuid = (value) => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function validationError(res, message) {
  return res.status(400).json({ error: message });
}

function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
}

function dayString(date) {
  return date.toISOString().slice(0, 10);
}

function daysBetweenInclusive(start, end) {
  return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
}

function numberValue(value) {
  return Number(value || 0);
}

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function ensureBalances(tx, userId, year) {
  const types = await tx.leaveType.findMany({ where: { isActive: true } });
  return Promise.all(types.map((type) => tx.leaveBalance.upsert({
    where: { userId_leaveTypeId_year: { userId, leaveTypeId: type.id, year } },
    update: { allocatedDays: type.daysAllowedPerYear },
    create: {
      userId,
      leaveTypeId: type.id,
      year,
      allocatedDays: type.daysAllowedPerYear,
    },
  })));
}

async function serializableTransaction(operation) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: 'Serializable' });
    } catch (error) {
      console.error('[leaveController.serializableTransaction] Transaction attempt failed', error);
      if (error.code !== 'P2034' || attempt === 2) throw error;
    }
  }
  throw new Error('Unable to complete leave transaction');
}

const getLeaveTypes = asyncHandler(async (_req, res) => {
  const types = await prisma.leaveType.findMany({
    where: { isActive: true },
    orderBy: { code: 'asc' },
    select: {
      id: true,
      code: true,
      name: true,
      description: true,
      daysAllowedPerYear: true,
      policy: true,
      requiresDocument: true,
      isPaid: true,
    },
  });
  return res.json(types);
});

const updateLeaveType = asyncHandler(async (req, res) => {
  const { daysAllowedPerYear, description, requiresDocument, isPaid, policy } = req.body || {};
  if (!validUuid(req.params.id)) return validationError(res, 'Leave type ID is invalid');
  if (!Number.isInteger(daysAllowedPerYear) || daysAllowedPerYear < 0 || daysAllowedPerYear > 365) {
    return validationError(res, 'Annual leave quota must be a whole number between 0 and 365');
  }
  if (description !== undefined && description !== null && typeof description !== 'string') {
    return validationError(res, 'Policy description must be text');
  }
  if (requiresDocument !== undefined && typeof requiresDocument !== 'boolean') {
    return validationError(res, 'requiresDocument must be true or false');
  }
  if (isPaid !== undefined && typeof isPaid !== 'boolean') {
    return validationError(res, 'isPaid must be true or false');
  }
  if (policy !== undefined && !plainObject(policy)) return validationError(res, 'Policy details must be an object');

  const type = await prisma.leaveType.findUnique({ where: { id: req.params.id } });
  if (!type || !type.isActive) return res.status(404).json({ error: 'Leave type not found' });
  const year = currentYear();
  const balances = await prisma.leaveBalance.findMany({
    where: { leaveTypeId: type.id, year },
    select: { usedDays: true, pendingDays: true },
  });
  if (balances.some((balance) => numberValue(balance.usedDays) + numberValue(balance.pendingDays) > daysAllowedPerYear)) {
    return validationError(res, 'The quota cannot be lower than leave already used or pending this year');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.leaveType.update({
      where: { id: type.id },
      data: {
        daysAllowedPerYear,
        ...(description !== undefined ? { description: description ? description.trim() : null } : {}),
        ...(requiresDocument !== undefined ? { requiresDocument } : {}),
        ...(isPaid !== undefined ? { isPaid } : {}),
        ...(policy !== undefined ? { policy } : {}),
      },
    });
    await tx.leaveBalance.updateMany({
      where: { leaveTypeId: type.id, year },
      data: { allocatedDays: daysAllowedPerYear },
    });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'UPDATE_LEAVE_POLICY',
        entityType: 'LeaveType',
        entityId: type.id,
        ipAddress: req.ip,
        metadata: { daysAllowedPerYear, requiresDocument, isPaid },
      },
    });
    return saved;
  });
  return res.json(updated);
});

const getMyLeave = asyncHandler(async (req, res) => {
  const year = Number(req.query.year || currentYear());
  if (!Number.isInteger(year) || year < 2000 || year > 9999) return validationError(res, 'Year is invalid');
  const [balances, requests] = await serializableTransaction(async (tx) => {
    await ensureBalances(tx, req.user.id, year);
    return Promise.all([
      tx.leaveBalance.findMany({
        where: { userId: req.user.id, year, leaveType: { isActive: true } },
        orderBy: { leaveType: { code: 'asc' } },
        include: { leaveType: { select: { id: true, code: true, name: true, isPaid: true } } },
      }),
      tx.leaveRequest.findMany({
        where: { userId: req.user.id },
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          startDate: true,
          endDate: true,
          duration: true,
          reason: true,
          status: true,
          submittedAt: true,
          approvals: {
            orderBy: { actedAt: 'asc' },
            select: {
              id: true,
              stage: true,
              action: true,
              remarks: true,
              actedAt: true,
              actor: { select: { firstName: true, lastName: true, role: true } },
            },
          },
          leaveType: { select: { id: true, code: true, name: true } },
          user: {
            select: {
              teamMembership: { select: { team: { select: { isActive: true } } } },
            },
          },
        },
      }),
    ]);
  });
  return res.json({
    year,
    balances: balances.map((balance) => {
      const total = numberValue(balance.allocatedDays);
      const used = numberValue(balance.usedDays);
      const pending = numberValue(balance.pendingDays);
      return { ...balance, total, used, pending, available: total - used - pending };
    }),
    requests,
  });
});

const applyLeave = asyncHandler(async (req, res) => {
  const { leaveTypeId, duration, startDate: startValue, endDate: endValue, reason, supportingDocument } = req.body || {};
  const startDate = parseDate(startValue);
  const endDate = parseDate(endValue || startValue);
  if (!startDate || !endDate || endDate < startDate) return validationError(res, 'Enter a valid leave date range');
  if (startDate.getUTCFullYear() !== currentYear() || endDate.getUTCFullYear() !== currentYear()) {
    return validationError(res, `Leave dates must be within ${currentYear()} to use the current-year balance`);
  }
  if (!['FULL_DAY', 'HALF_DAY', 'MULTI_DAY'].includes(duration)) {
    return validationError(res, 'Choose full-day, half-day, or multi-day leave');
  }
  const dateCount = daysBetweenInclusive(startDate, endDate);
  if (duration === 'HALF_DAY' && dateCount !== 1) return validationError(res, 'Half-day leave must be a single date');
  if (duration === 'FULL_DAY' && dateCount !== 1) return validationError(res, 'Use multi-day leave for a date range');
  if (duration === 'MULTI_DAY' && dateCount < 2) return validationError(res, 'Multi-day leave must cover at least two dates');
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 2000) {
    return validationError(res, 'A reason of up to 2,000 characters is required');
  }
  if (typeof leaveTypeId !== 'string') return validationError(res, 'Choose a leave type');
  if (!validUuid(leaveTypeId)) return validationError(res, 'Selected leave type ID is invalid');

  const leaveType = await prisma.leaveType.findFirst({ where: { id: leaveTypeId, isActive: true } });
  if (!leaveType) return validationError(res, 'Selected leave type is unavailable');
  let documentPath = null;
  if (supportingDocument) {
    try {
      parseLeaveDocument(supportingDocument);
    } catch (error) {
      console.error('[leaveController.applyLeave] Invalid supporting document', error);
      return validationError(res, error.message);
    }
    documentPath = await saveLeaveDocument(supportingDocument);
  } else if (leaveType.requiresDocument) {
    return validationError(res, 'A supporting document is required for this leave type');
  }

  const requestedDays = duration === 'HALF_DAY' ? 0.5 : dateCount;
  try {
    const created = await serializableTransaction(async (tx) => {
      const balance = await tx.leaveBalance.upsert({
        where: {
          userId_leaveTypeId_year: {
            userId: req.user.id,
            leaveTypeId: leaveType.id,
            year: currentYear(),
          },
        },
        update: { allocatedDays: leaveType.daysAllowedPerYear },
        create: {
          userId: req.user.id,
          leaveTypeId: leaveType.id,
          year: currentYear(),
          allocatedDays: leaveType.daysAllowedPerYear,
        },
      });
      const available = numberValue(balance.allocatedDays) - numberValue(balance.usedDays) - numberValue(balance.pendingDays);
      if (available < requestedDays) {
        const error = new Error(`Insufficient ${leaveType.code} balance: ${available.toFixed(2)} days available`);
        error.status = 400;
        throw error;
      }
      const overlap = await tx.leaveRequest.findFirst({
        where: {
          userId: req.user.id,
          status: { in: ['PENDING', 'TL_RECOMMENDED', 'APPROVED'] },
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
        select: { id: true },
      });
      if (overlap) {
        const error = new Error('These dates overlap with an existing pending or approved leave request');
        error.status = 400;
        throw error;
      }

      const membership = await tx.teamMember.findFirst({
        where: { userId: req.user.id, team: { isActive: true } },
        select: { team: { select: { leaderId: true, name: true } } },
      });
      const recipient = membership
        ? membership.team.leaderId
        : (await tx.user.findFirst({ where: { role: 'HR_MANAGER', isActive: true }, select: { id: true } }))?.id;
      const request = await tx.leaveRequest.create({
        data: {
          userId: req.user.id,
          leaveTypeId: leaveType.id,
          startDate,
          endDate,
          duration,
          reason: reason.trim(),
          supportingDocPath: documentPath,
        },
        select: { id: true, status: true, startDate: true, endDate: true, duration: true },
      });
      await tx.leaveBalance.update({
        where: { id: balance.id },
        data: { pendingDays: { increment: requestedDays } },
      });
      if (recipient) {
        await tx.notification.create({
          data: {
            userId: recipient,
            type: 'LEAVE',
            title: 'Leave request for review',
            message: `${req.user.employeeId} submitted a ${requestedDays}-day ${leaveType.name} request (${dayString(startDate)} to ${dayString(endDate)}).`,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          actorId: req.user.id,
          action: 'APPLY_FOR_LEAVE',
          entityType: 'LeaveRequest',
          entityId: request.id,
          ipAddress: req.ip,
          metadata: { leaveType: leaveType.code, requestedDays, startDate: dayString(startDate), endDate: dayString(endDate) },
        },
      });
      return request;
    });
    return res.status(201).json(created);
  } catch (error) {
    console.error('[leaveController.applyLeave] Leave request transaction failed', error);
    if (documentPath) await deleteLeaveDocument(documentPath);
    throw error;
  }
});

const cancelLeave = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.id)) return validationError(res, 'Leave request ID is invalid');
  const result = await prisma.$transaction(async (tx) => {
    const request = await tx.leaveRequest.findFirst({
      where: { id: req.params.id, userId: req.user.id, status: 'PENDING' },
      include: { leaveType: true },
    });
    if (!request) {
      const error = new Error('Only your pending leave requests can be cancelled');
      error.status = 400;
      throw error;
    }
    const days = request.duration === 'HALF_DAY' ? 0.5 : daysBetweenInclusive(request.startDate, request.endDate);
    const balance = await tx.leaveBalance.findUnique({
      where: { userId_leaveTypeId_year: { userId: req.user.id, leaveTypeId: request.leaveTypeId, year: request.startDate.getUTCFullYear() } },
    });
    if (!balance || numberValue(balance.pendingDays) < days) throw new Error('Pending leave balance is inconsistent');
    await tx.leaveBalance.update({ where: { id: balance.id }, data: { pendingDays: { decrement: days } } });
    const updated = await tx.leaveRequest.update({ where: { id: request.id }, data: { status: 'CANCELLED' } });
    await tx.auditLog.create({
      data: { actorId: req.user.id, action: 'CANCEL_LEAVE', entityType: 'LeaveRequest', entityId: request.id, ipAddress: req.ip },
    });
    return updated;
  });
  return res.json(result);
});

function approvalInclude() {
  return {
    leaveType: { select: { id: true, code: true, name: true } },
    user: {
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        email: true,
        teamMembership: { select: { team: { select: { id: true, name: true, leaderId: true, isActive: true } } } },
      },
    },
    approvals: {
      orderBy: { actedAt: 'asc' },
      select: {
        id: true,
        stage: true,
        action: true,
        remarks: true,
        actedAt: true,
        actor: { select: { firstName: true, lastName: true, role: true } },
      },
    },
  };
}

const getLeaveApprovals = asyncHandler(async (req, res) => {
  if (req.user.role === 'TEAM_LEADER') {
    const [queue, history] = await Promise.all([
      prisma.leaveRequest.findMany({
        where: {
          status: 'PENDING',
          user: { teamMembership: { team: { leaderId: req.user.id, isActive: true } } },
        },
        orderBy: { submittedAt: 'asc' },
        include: approvalInclude(),
      }),
      prisma.leaveRequest.findMany({
        where: { user: { teamMembership: { team: { leaderId: req.user.id, isActive: true } } } },
        orderBy: { submittedAt: 'desc' },
        include: approvalInclude(),
      }),
    ]);
    return res.json({ queue, history });
  }

  const [queue, history] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: {
        OR: [
          { status: 'TL_RECOMMENDED' },
          { status: 'PENDING', user: { teamMembership: { is: null } } },
          { status: 'PENDING', user: { teamMembership: { is: { team: { isActive: false } } } } },
        ],
      },
      orderBy: { submittedAt: 'asc' },
      include: approvalInclude(),
    }),
    prisma.leaveRequest.findMany({
      orderBy: { submittedAt: 'desc' },
      include: approvalInclude(),
    }),
  ]);
  return res.json({ queue, history });
});

async function getActiveMembership(tx, userId) {
  return tx.teamMember.findFirst({
    where: { userId, team: { isActive: true } },
    select: { team: { select: { id: true, name: true, leaderId: true } } },
  });
}

async function notifyUser(tx, userId, title, message) {
  if (!userId) return;
  await tx.notification.create({ data: { userId, type: 'LEAVE', title, message } });
}

const reviewLeaveAsTeamLeader = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.id)) return validationError(res, 'Leave request ID is invalid');
  const { action, remarks } = req.body || {};
  if (!['RECOMMENDED', 'REJECTED'].includes(action)) return validationError(res, 'Choose recommend or reject');
  if (typeof remarks !== 'string' || !remarks.trim()) return validationError(res, 'Review remarks are required');

  const updated = await prisma.$transaction(async (tx) => {
    const request = await tx.leaveRequest.findUnique({
      where: { id: req.params.id },
      include: { leaveType: true },
    });
    if (!request) {
      const error = new Error('Leave request not found');
      error.status = 404;
      throw error;
    }
    const membership = await getActiveMembership(tx, request.userId);
    if (!membership || membership.team.leaderId !== req.user.id) {
      const error = new Error('You can only review leave requests from your assigned team members');
      error.status = 403;
      throw error;
    }
    if (request.status !== 'PENDING') {
      const error = new Error('This leave request is no longer awaiting Team Leader review');
      error.status = 400;
      throw error;
    }
    const saved = await tx.leaveRequest.update({
      where: { id: request.id },
      data: { status: action === 'RECOMMENDED' ? 'TL_RECOMMENDED' : 'REJECTED' },
    });
    await tx.leaveApproval.create({
      data: {
        leaveRequestId: request.id,
        stage: 'TEAM_LEADER',
        action,
        remarks: remarks.trim(),
        actorId: req.user.id,
      },
    });
    if (action === 'REJECTED') {
      const balance = await tx.leaveBalance.findUnique({
        where: {
          userId_leaveTypeId_year: {
            userId: request.userId,
            leaveTypeId: request.leaveTypeId,
            year: request.startDate.getUTCFullYear(),
          },
        },
      });
      const days = request.duration === 'HALF_DAY' ? 0.5 : daysBetweenInclusive(request.startDate, request.endDate);
      if (!balance || numberValue(balance.pendingDays) < days) throw new Error('Pending leave balance is inconsistent');
      await tx.leaveBalance.update({ where: { id: balance.id }, data: { pendingDays: { decrement: days } } });
    }
    if (action === 'RECOMMENDED') {
      const hr = await tx.user.findFirst({ where: { role: 'HR_MANAGER', isActive: true }, select: { id: true } });
      await notifyUser(tx, hr?.id, 'Leave request needs final review', `${request.leaveType.name} request from ${request.startDate.toISOString().slice(0, 10)} was recommended by the Team Leader.`);
    }
    await notifyUser(
      tx,
      request.userId,
      action === 'RECOMMENDED' ? 'Leave request recommended' : 'Leave request rejected',
      action === 'RECOMMENDED' ? 'Your Team Leader recommended your leave request for HR review.' : `Your Team Leader rejected your leave request: ${remarks.trim()}`,
    );
    await tx.auditLog.create({
      data: { actorId: req.user.id, action: `TL_${action}_LEAVE`, entityType: 'LeaveRequest', entityId: request.id, ipAddress: req.ip },
    });
    return saved;
  });
  return res.json(updated);
});

const reviewLeaveAsHr = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.id)) return validationError(res, 'Leave request ID is invalid');
  const { action, remarks } = req.body || {};
  if (!['APPROVED', 'REJECTED'].includes(action)) return validationError(res, 'Choose approve or reject');
  if (typeof remarks !== 'string' || !remarks.trim()) return validationError(res, 'Review remarks are required');

  const updated = await prisma.$transaction(async (tx) => {
    const request = await tx.leaveRequest.findUnique({ where: { id: req.params.id }, include: { leaveType: true } });
    if (!request) {
      const error = new Error('Leave request not found');
      error.status = 404;
      throw error;
    }
    const membership = await getActiveMembership(tx, request.userId);
    if (membership && request.status !== 'TL_RECOMMENDED') {
      const error = new Error('Team Leader recommendation is required before HR can make a final decision');
      error.status = 400;
      throw error;
    }
    if (!membership && request.status !== 'PENDING') {
      const error = new Error('This request is not awaiting HR review');
      error.status = 400;
      throw error;
    }
    if (!['PENDING', 'TL_RECOMMENDED'].includes(request.status)) {
      const error = new Error('This leave request has already been decided');
      error.status = 400;
      throw error;
    }
    const balance = await tx.leaveBalance.findUnique({
      where: {
        userId_leaveTypeId_year: {
          userId: request.userId,
          leaveTypeId: request.leaveTypeId,
          year: request.startDate.getUTCFullYear(),
        },
      },
    });
    const days = request.duration === 'HALF_DAY' ? 0.5 : daysBetweenInclusive(request.startDate, request.endDate);
    if (!balance || numberValue(balance.pendingDays) < days) throw new Error('Pending leave balance is inconsistent');
    await tx.leaveBalance.update({
      where: { id: balance.id },
      data: {
        pendingDays: { decrement: days },
        ...(action === 'APPROVED' ? { usedDays: { increment: days } } : {}),
      },
    });
    const saved = await tx.leaveRequest.update({ where: { id: request.id }, data: { status: action } });
    await tx.leaveApproval.create({
      data: {
        leaveRequestId: request.id,
        stage: 'HR_MANAGER',
        action,
        remarks: remarks.trim(),
        actorId: req.user.id,
      },
    });
    await notifyUser(
      tx,
      request.userId,
      action === 'APPROVED' ? 'Leave request approved' : 'Leave request rejected',
      action === 'APPROVED' ? 'HR approved your leave request.' : `HR rejected your leave request: ${remarks.trim()}`,
    );
    await tx.auditLog.create({
      data: { actorId: req.user.id, action: `HR_${action}_LEAVE`, entityType: 'LeaveRequest', entityId: request.id, ipAddress: req.ip },
    });
    return saved;
  });
  return res.json(updated);
});

module.exports = {
  applyLeave,
  cancelLeave,
  getLeaveApprovals,
  getLeaveTypes,
  getMyLeave,
  reviewLeaveAsHr,
  reviewLeaveAsTeamLeader,
  updateLeaveType,
};
