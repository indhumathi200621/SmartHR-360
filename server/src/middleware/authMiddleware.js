const jwt = require('jsonwebtoken');
const prisma = require('../config/prisma');
const { asyncHandler } = require('../utils/asyncHandler');

const requireAuth = asyncHandler(async (req, res, next) => {
  const authorization = req.get('authorization');
  const bearerToken = authorization && authorization.match(/^Bearer\s+(.+)$/i);
  const token = req.cookies.token || (bearerToken && bearerToken[1]);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (_error) {
    return res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
  if (!payload || typeof payload !== 'object' || typeof payload.id !== 'string') {
    return res.status(401).json({ error: 'Invalid authentication token' });
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.id },
    select: { id: true, employeeId: true, role: true, email: true, isActive: true },
  });
  if (!user || !user.isActive) {
    return res.status(401).json({ error: 'User account is inactive or unavailable' });
  }

  req.user = {
    id: user.id,
    employeeId: user.employeeId,
    role: user.role,
    email: user.email,
  };
  return next();
});

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to access this resource' });
    }
    return next();
  };
}

module.exports = { requireAuth, requireRole };
