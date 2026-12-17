const express = require('express');
const {
  applyLeave,
  cancelLeave,
  getLeaveApprovals,
  getLeaveTypes,
  getMyLeave,
  reviewLeaveAsHr,
  reviewLeaveAsTeamLeader,
  updateLeaveType,
} = require('../controllers/leaveController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/types', getLeaveTypes);
router.put('/types/:id', requireRole('HR_MANAGER'), updateLeaveType);
router.get('/my', getMyLeave);
router.post('/apply', applyLeave);
router.get('/approvals', requireRole('TEAM_LEADER', 'HR_MANAGER'), getLeaveApprovals);
router.post('/:id/cancel', cancelLeave);
router.post('/:id/tl-review', requireRole('TEAM_LEADER'), reviewLeaveAsTeamLeader);
router.post('/:id/hr-review', requireRole('HR_MANAGER'), reviewLeaveAsHr);

module.exports = router;
