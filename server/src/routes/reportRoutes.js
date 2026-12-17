const express = require('express');
const { exportReportCsv, getReportSummary } = require('../controllers/reportController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth, requireRole('HR_MANAGER', 'TEAM_LEADER'));
router.get('/summary', getReportSummary);
router.get('/export/csv', exportReportCsv);

module.exports = router;
