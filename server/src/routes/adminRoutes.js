const express = require('express');
const {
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
} = require('../controllers/adminController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/shifts', getShifts);
router.post('/shifts', requireRole('HR_MANAGER'), createShift);
router.post('/shifts/assign', requireRole('HR_MANAGER'), assignShift);
router.get('/holidays', getHolidays);
router.post('/holidays', requireRole('HR_MANAGER'), createHoliday);
router.post('/holidays/seed-tn', requireRole('HR_MANAGER'), seedTnGovtHolidays);
router.delete('/holidays/:id', requireRole('HR_MANAGER'), deleteHoliday);
router.get('/weekly-offs', getWeeklyOffs);
router.put('/weekly-offs', requireRole('HR_MANAGER'), updateWeeklyOffs);
router.get('/audit-logs', requireRole('HR_MANAGER'), getAuditLogs);

module.exports = router;
