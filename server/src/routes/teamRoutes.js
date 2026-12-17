const express = require('express');
const { createTeam, getDepartments, getTeams } = require('../controllers/employeeController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/', requireRole('HR_MANAGER', 'TEAM_LEADER'), getTeams);
router.post('/', requireRole('HR_MANAGER'), createTeam);
router.get('/departments', requireRole('HR_MANAGER', 'TEAM_LEADER'), getDepartments);

module.exports = router;
