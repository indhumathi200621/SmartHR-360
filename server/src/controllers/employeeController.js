const bcrypt = require('bcryptjs');
const { asyncHandler } = require('../utils/asyncHandler');
const prisma = require('../config/prisma');
const { deleteFaceSnapshot } = require('../utils/snapshotUtils');

const currentYear = () => Number(new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));

const employeeSelect = {
  id: true,
  employeeId: true,
  email: true,
  firstName: true,
  lastName: true,
  phone: true,
  role: true,
  designation: true,
  isActive: true,
  departmentId: true,
  joinedAt: true,
  department: { select: { id: true, name: true } },
  faceEnrollment: { select: { isActive: true } },
  teamMembership: {
    select: {
      team: { select: { id: true, name: true } },
    },
  },
  leaveBalances: {
    where: { year: currentYear() },
    select: {
      year: true,
      allocatedDays: true,
      usedDays: true,
      leaveType: { select: { id: true, code: true, name: true } },
    },
  },
};

const validRoles = ['HR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE'];
const defaultPassword = 'Welcome@123';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

async function validateDepartmentAndTeam(tx, departmentId, teamId) {
  const [department, team] = await Promise.all([
    departmentId ? tx.department.findUnique({ where: { id: departmentId }, select: { id: true, isActive: true } }) : null,
    teamId ? tx.team.findUnique({ where: { id: teamId }, select: { id: true, departmentId: true, isActive: true } }) : null,
  ]);
  if (departmentId && (!department || !department.isActive)) {
    return { error: 'The selected department is unavailable' };
  }
  if (teamId && (!team || !team.isActive)) {
    return { error: 'The selected team is unavailable' };
  }
  if (team && departmentId && team.departmentId && team.departmentId !== departmentId) {
    return { error: 'The selected team does not belong to the selected department' };
  }
  return { department, team };
}

function formatEmployee(user) {
  const { teamMembership, faceEnrollment, ...employee } = user;
  return {
    ...employee,
    faceEnrolled: Boolean(faceEnrollment?.isActive),
    team: teamMembership ? teamMembership.team : null,
    leaveBalances: user.leaveBalances.map((balance) => ({
      ...balance,
      allocatedDays: Number(balance.allocatedDays),
      usedDays: Number(balance.usedDays),
    })),
  };
}

const getEmployees = asyncHandler(async (req, res) => {
  const where = req.user.role === 'TEAM_LEADER'
    ? {
      role: 'EMPLOYEE',
      teamMembership: { team: { isActive: true, leaderId: req.user.id } },
    }
    : {};
  const users = await prisma.user.findMany({
    where,
    select: employeeSelect,
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });
  return res.json(users.map(formatEmployee));
});

const createEmployee = asyncHandler(async (req, res) => {
  const {
    employeeId, email, firstName, lastName, password, phone, role, designation, departmentId, teamId,
  } = req.body || {};
  if (![employeeId, email, firstName, lastName].every(isNonEmptyString)) {
    return badRequest(res, 'Employee ID, email, first name, and last name are required');
  }
  if (role !== undefined && !validRoles.includes(role)) {
    return badRequest(res, 'A valid employee role is required');
  }
  if (password !== undefined && (typeof password !== 'string' || password.length < 8)) {
    return badRequest(res, 'Password must be at least 8 characters');
  }
  if (phone !== undefined && phone !== null && typeof phone !== 'string') {
    return badRequest(res, 'Phone must be a string');
  }
  if (designation !== undefined && designation !== null && typeof designation !== 'string') {
    return badRequest(res, 'Designation must be a string');
  }
  if (departmentId !== undefined && departmentId !== null && typeof departmentId !== 'string') {
    return badRequest(res, 'Department ID must be a string');
  }
  if (teamId !== undefined && teamId !== null && typeof teamId !== 'string') {
    return badRequest(res, 'Team ID must be a string');
  }
  if ((departmentId && !isUuid(departmentId)) || (teamId && !isUuid(teamId))) {
    return badRequest(res, 'Department or team ID is invalid');
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedEmployeeId = employeeId.trim();
  const [existingEmail, existingEmployeeId] = await Promise.all([
    prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } }),
    prisma.user.findUnique({ where: { employeeId: normalizedEmployeeId }, select: { id: true } }),
  ]);
  if (existingEmail) return badRequest(res, 'An account with this email already exists');
  if (existingEmployeeId) return badRequest(res, 'This employee ID is already in use');

  const result = await prisma.$transaction(async (tx) => {
    const assignment = await validateDepartmentAndTeam(tx, departmentId || null, teamId || null);
    if (assignment.error) {
      const error = new Error(assignment.error);
      error.status = 400;
      throw error;
    }
    const user = await tx.user.create({
      data: {
        employeeId: normalizedEmployeeId,
        email: normalizedEmail,
        passwordHash: await bcrypt.hash(password || defaultPassword, 12),
        isActivated: true,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone ? phone.trim() : null,
        role: role || 'EMPLOYEE',
        designation: designation ? designation.trim() : null,
        departmentId: departmentId || (assignment.team && assignment.team.departmentId) || null,
      },
      select: { id: true, ...employeeSelect },
    });
    if (teamId) {
      await tx.teamMember.create({ data: { userId: user.id, teamId } });
    }
    const leaveTypes = await tx.leaveType.findMany({ select: { id: true, daysAllowedPerYear: true } });
    if (leaveTypes.length) {
      await tx.leaveBalance.createMany({
        data: leaveTypes.map(({ id, daysAllowedPerYear }) => ({
          userId: user.id,
          leaveTypeId: id,
          year: currentYear(),
          allocatedDays: daysAllowedPerYear,
        })),
      });
    }
    const createdUser = await tx.user.findUnique({ where: { id: user.id }, select: employeeSelect });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'CREATE_EMPLOYEE',
        entityType: 'User',
        entityId: user.id,
        ipAddress: req.ip,
        metadata: { employeeId: normalizedEmployeeId, email: normalizedEmail, role: role || 'EMPLOYEE' },
      },
    });
    return createdUser;
  });
  return res.status(201).json(formatEmployee(result));
});

const updateEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return badRequest(res, 'Employee ID is invalid');
  const { role, designation, departmentId, teamId, isActive } = req.body || {};
  const data = {};
  if (role !== undefined) {
    if (!validRoles.includes(role)) return badRequest(res, 'A valid employee role is required');
    data.role = role;
  }
  if (designation !== undefined) {
    if (designation !== null && typeof designation !== 'string') return badRequest(res, 'Designation must be a string');
    data.designation = designation === null ? null : designation.trim() || null;
  }
  if (departmentId !== undefined) {
    if (departmentId !== null && typeof departmentId !== 'string') return badRequest(res, 'Department ID must be a string');
    data.departmentId = departmentId;
  }
  if (teamId !== undefined && teamId !== null && typeof teamId !== 'string') {
    return badRequest(res, 'Team ID must be a string');
  }
  if ((departmentId && !isUuid(departmentId)) || (teamId && !isUuid(teamId))) {
    return badRequest(res, 'Department or team ID is invalid');
  }
  if (isActive !== undefined) {
    if (typeof isActive !== 'boolean') return badRequest(res, 'isActive must be a boolean');
    data.isActive = isActive;
  }
  if (!Object.keys(data).length && teamId === undefined) {
    return badRequest(res, 'At least one employee field must be provided');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.user.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      const error = new Error('Employee not found');
      error.status = 404;
      throw error;
    }
    const assignment = await validateDepartmentAndTeam(
      tx,
      departmentId === undefined ? null : departmentId,
      teamId || null,
    );
    if (assignment.error) {
      const error = new Error(assignment.error);
      error.status = 400;
      throw error;
    }
    if (teamId && departmentId === undefined && assignment.team && assignment.team.departmentId) {
      data.departmentId = assignment.team.departmentId;
    }
    const user = await tx.user.update({ where: { id }, data, select: { id: true, ...employeeSelect } });
    if (teamId !== undefined) {
      if (teamId === null) {
        await tx.teamMember.deleteMany({ where: { userId: id } });
      } else {
        await tx.teamMember.upsert({
          where: { userId: id },
          update: { teamId },
          create: { userId: id, teamId },
        });
      }
    }
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'UPDATE_EMPLOYEE',
        entityType: 'User',
        entityId: id,
        ipAddress: req.ip,
        metadata: { ...data, ...(teamId !== undefined ? { teamId } : {}) },
      },
    });
    return user;
  });
  return res.json(formatEmployee(updated));
});

const deleteEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return badRequest(res, 'Employee ID is invalid');
  if (id === req.user.id) return badRequest(res, 'You cannot delete your own account');

  const snapshotPaths = await prisma.$transaction(async (tx) => {
    const employee = await tx.user.findUnique({
      where: { id },
      select: {
        id: true,
        employeeId: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        faceEnrollment: { select: { referenceImagePath: true } },
        attendance: {
          select: {
            verifications: { select: { photoPath: true } },
          },
        },
      },
    });
    if (!employee) {
      const error = new Error('Employee not found');
      error.status = 404;
      throw error;
    }

    const paths = [
      employee.faceEnrollment?.referenceImagePath,
      ...employee.attendance.flatMap(({ verifications }) => verifications.map(({ photoPath }) => photoPath)),
    ].filter(Boolean);

    await tx.leaveApproval.deleteMany({ where: { actorId: id } });
    await tx.team.deleteMany({ where: { leaderId: id } });
    await tx.user.delete({ where: { id } });
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'DELETE_EMPLOYEE',
        entityType: 'User',
        entityId: id,
        ipAddress: req.ip,
        metadata: {
          employeeId: employee.employeeId,
          email: employee.email,
          firstName: employee.firstName,
          lastName: employee.lastName,
          role: employee.role,
        },
      },
    });
    return paths;
  });

  await Promise.all([...new Set(snapshotPaths)].map(deleteFaceSnapshot));
  return res.json({ message: 'Employee deleted successfully' });
});

const getTeams = asyncHandler(async (req, res) => {
  const where = { isActive: true };
  if (req.user.role === 'TEAM_LEADER') where.leaderId = req.user.id;
  const teams = await prisma.team.findMany({
    where,
    orderBy: [{ name: 'asc' }],
    select: {
      id: true,
      name: true,
      department: { select: { id: true, name: true } },
      leader: { select: { id: true, employeeId: true, firstName: true, lastName: true, email: true } },
      members: {
        select: {
          user: { select: { id: true, employeeId: true, firstName: true, lastName: true, email: true, role: true, isActive: true } },
        },
      },
    },
  });
  return res.json(teams.map((team) => ({
    ...team,
    members: team.members.map(({ user }) => user),
  })));
});

const createTeam = asyncHandler(async (req, res) => {
  const { name, leaderId, departmentId, memberIds } = req.body || {};
  if (!isNonEmptyString(name) || !isNonEmptyString(leaderId)) {
    return badRequest(res, 'Team name and team leader are required');
  }
  if (departmentId !== undefined && departmentId !== null && typeof departmentId !== 'string') {
    return badRequest(res, 'Department ID must be a string');
  }
  if (memberIds !== undefined && (!Array.isArray(memberIds) || memberIds.some((id) => !isNonEmptyString(id)))) {
    return badRequest(res, 'Team members must be an array of employee IDs');
  }
  if (!isUuid(leaderId) || (departmentId && !isUuid(departmentId)) || (memberIds || []).some((id) => !isUuid(id))) {
    return badRequest(res, 'Team leader, department, or member ID is invalid');
  }
  const uniqueMemberIds = [...new Set(memberIds || [])];
  if (uniqueMemberIds.length !== (memberIds || []).length) {
    return badRequest(res, 'Team members cannot contain duplicates');
  }
  if (uniqueMemberIds.includes(leaderId)) {
    return badRequest(res, 'The team leader cannot also be assigned as a team member');
  }

  const team = await prisma.$transaction(async (tx) => {
    const [leader, department, members] = await Promise.all([
      tx.user.findUnique({ where: { id: leaderId }, select: { id: true, role: true, isActive: true } }),
      departmentId ? tx.department.findUnique({ where: { id: departmentId }, select: { id: true, isActive: true } }) : null,
      uniqueMemberIds.length
        ? tx.user.findMany({ where: { id: { in: uniqueMemberIds }, role: 'EMPLOYEE', isActive: true }, select: { id: true } })
        : [],
    ]);
    if (!leader || !leader.isActive || leader.role !== 'TEAM_LEADER') {
      const error = new Error('Select an active user with the Team Leader role');
      error.status = 400;
      throw error;
    }
    if (departmentId && (!department || !department.isActive)) {
      const error = new Error('The selected department is unavailable');
      error.status = 400;
      throw error;
    }
    if (members.length !== uniqueMemberIds.length) {
      const error = new Error('Every team member must be an active employee');
      error.status = 400;
      throw error;
    }
    const created = await tx.team.create({
      data: { name: name.trim(), leaderId, departmentId: departmentId || null },
      select: { id: true, name: true },
    });
    for (const userId of uniqueMemberIds) {
      await tx.teamMember.upsert({
        where: { userId },
        update: { teamId: created.id },
        create: { userId, teamId: created.id },
      });
    }
    if (departmentId && uniqueMemberIds.length) {
      await tx.user.updateMany({
        where: { id: { in: uniqueMemberIds } },
        data: { departmentId },
      });
    }
    await tx.auditLog.create({
      data: {
        actorId: req.user.id,
        action: 'CREATE_TEAM',
        entityType: 'Team',
        entityId: created.id,
        ipAddress: req.ip,
        metadata: { name: created.name, leaderId, departmentId: departmentId || null, memberIds: uniqueMemberIds },
      },
    });
    return created;
  });
  return res.status(201).json(team);
});

const getDepartments = asyncHandler(async (req, res) => {
  const where = { isActive: true };
  if (req.user.role === 'TEAM_LEADER') {
    const teams = await prisma.team.findMany({
      where: { leaderId: req.user.id, isActive: true },
      select: { departmentId: true },
    });
    where.id = { in: [...new Set(teams.map(({ departmentId }) => departmentId).filter(Boolean))] };
  }
  const departments = await prisma.department.findMany({
    where,
    select: { id: true, name: true, code: true },
    orderBy: { name: 'asc' },
  });
  return res.json(departments);
});

module.exports = {
  getEmployees,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  getTeams,
  createTeam,
  getDepartments,
};
