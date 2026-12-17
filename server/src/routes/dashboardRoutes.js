const express = require('express');
const { getEmployeeDashboard, getHrDashboard, getTlDashboard } = require('../controllers/dashboardController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/hr', requireRole('HR_MANAGER'), getHrDashboard);
router.get('/tl', requireRole('TEAM_LEADER'), getTlDashboard);
router.get('/employee', requireRole('HR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE'), getEmployeeDashboard);

module.exports = router;
