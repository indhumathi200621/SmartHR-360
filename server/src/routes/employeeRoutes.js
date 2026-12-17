const express = require('express');
const {
  createEmployee,
  getEmployees,
  updateEmployee,
} = require('../controllers/employeeController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/', requireRole('HR_MANAGER', 'TEAM_LEADER'), getEmployees);
router.post('/', requireRole('HR_MANAGER'), createEmployee);
router.patch('/:id', requireRole('HR_MANAGER'), updateEmployee);

module.exports = router;
