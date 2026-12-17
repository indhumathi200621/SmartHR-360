const prisma = require('../config/prisma');
const { asyncHandler } = require('../utils/asyncHandler');

function validUuid(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

const getNotifications = asyncHandler(async (req, res) => {
  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, type: true, title: true, message: true, readAt: true, createdAt: true },
    }),
    prisma.notification.count({ where: { userId: req.user.id, readAt: null } }),
  ]);
  return res.json({ notifications, unreadCount });
});

const markNotificationRead = asyncHandler(async (req, res) => {
  if (!validUuid(req.params.id)) return res.status(400).json({ error: 'Notification ID is invalid' });
  const updated = await prisma.notification.updateMany({
    where: { id: req.params.id, userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  if (!updated.count) {
    const exists = await prisma.notification.findFirst({ where: { id: req.params.id, userId: req.user.id }, select: { id: true } });
    if (!exists) return res.status(404).json({ error: 'Notification not found' });
  }
  return res.json({ message: 'Notification marked as read' });
});

const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const result = await prisma.notification.updateMany({
    where: { userId: req.user.id, readAt: null },
    data: { readAt: new Date() },
  });
  return res.json({ markedRead: result.count });
});

module.exports = { getNotifications, markAllNotificationsRead, markNotificationRead };
