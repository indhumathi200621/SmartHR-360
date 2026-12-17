const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { asyncHandler } = require('../utils/asyncHandler');
const prisma = require('../config/prisma');

const isProduction = process.env.NODE_ENV === 'production';
const cookieOptions = {
  httpOnly: true,
  sameSite: isProduction ? 'none' : 'lax',
  secure: isProduction,
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: '/',
};

function createToken(user) {
  if (!process.env.JWT_SECRET) {
    const error = new Error('JWT_SECRET is not configured');
    error.status = 500;
    throw error;
  }
  return jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

function profile(user) {
  return {
    id: user.id,
    employeeId: user.employeeId,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    name: `${user.firstName} ${user.lastName}`,
    role: user.role,
    designation: user.designation,
    phone: user.phone,
  };
}

const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    !currentPassword ||
    newPassword.length < 8
  ) {
    return res.status(400).json({ error: 'Current password and a new password of at least 8 characters are required' });
  }
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user || !user.isActive) {
    return res.status(401).json({ error: 'User account is inactive or unavailable' });
  }
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  if (await bcrypt.compare(newPassword, user.passwordHash)) {
    return res.status(400).json({ error: 'Choose a new password different from your current password' });
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
    prisma.auditLog.create({
      data: { actorId: user.id, action: 'CHANGE_PASSWORD', entityType: 'User', entityId: user.id, ipAddress: req.ip },
    }),
  ]);
  return res.json({ message: 'Password updated successfully' });
});

const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !user.isActive || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: 'LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
    },
  });
  res.cookie('token', createToken(user), cookieOptions);
  return res.json({ user: profile(user) });
});

const activate = asyncHandler(async (req, res) => {
  const { employeeId, email, password } = req.body || {};
  if (
    typeof employeeId !== 'string' ||
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    !employeeId.trim() ||
    !email.trim() ||
    password.length < 8
  ) {
    return res.status(400).json({
      error: 'Employee ID, corporate email, and a password of at least 8 characters are required',
    });
  }

  const user = await prisma.user.findFirst({
    where: {
      employeeId: employeeId.trim(),
      email: email.trim().toLowerCase(),
      isActive: true,
      isActivated: false,
    },
  });
  if (!user) {
    return res.status(400).json({
      error: 'No eligible active employee account was found. Contact HR if you need assistance.',
    });
  }

  const activation = await prisma.user.updateMany({
    where: { id: user.id, isActive: true, isActivated: false },
    data: { passwordHash: await bcrypt.hash(password, 12), isActivated: true },
  });
  if (activation.count !== 1) {
    return res.status(400).json({
      error: 'This employee account has already been activated or is no longer available.',
    });
  }
  const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
  res.cookie('token', createToken(updatedUser), cookieOptions);
  return res.status(200).json({ user: profile(updatedUser) });
});

const logout = (_req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    sameSite: isProduction ? 'none' : 'lax',
    secure: isProduction,
    path: '/',
  });
  return res.json({ message: 'Logged out successfully' });
};

const me = asyncHandler(async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { teamMembership: { include: { team: { select: { id: true, name: true } } } } },
  });
  if (!user || !user.isActive) {
    return res.status(401).json({ error: 'User account is inactive or unavailable' });
  }
  return res.json({
    user: {
      ...profile(user),
      team: user.teamMembership ? user.teamMembership.team : null,
    },
  });
});

module.exports = { login, activate, logout, me, changePassword };
