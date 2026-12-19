const express = require('express');
const { rateLimit } = require('express-rate-limit');
const {
  checkIn,
  checkOut,
  deleteFace,
  enrollFace,
  enrollFaceForUser,
  getCompanyAttendance,
  getFaceStatus,
  getMyAttendance,
} = require('../controllers/attendanceController');
const {
  createAttendanceCorrection,
  getAttendanceCorrections,
  reviewAttendanceCorrection,
} = require('../controllers/attendanceCorrectionController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();
const allowedRoles = ['HR_MANAGER', 'TEAM_LEADER', 'EMPLOYEE'];
const verificationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many verification attempts. Please wait before retrying.' },
});

router.use(requireAuth, requireRole(...allowedRoles));
router.get('/face/status', getFaceStatus);
router.post('/face/enroll', enrollFace);
router.post('/face/enroll-for-user/:userId', requireRole('HR_MANAGER'), enrollFaceForUser);
router.delete('/face', deleteFace);
router.post('/check-in', verificationRateLimiter, checkIn);
router.post('/check-out', verificationRateLimiter, checkOut);
router.get('/my', getMyAttendance);
router.get('/company', requireRole('HR_MANAGER', 'TEAM_LEADER'), getCompanyAttendance);
router.post('/corrections', requireRole('EMPLOYEE'), createAttendanceCorrection);
router.get('/corrections', getAttendanceCorrections);
router.post('/corrections/:id/review', requireRole('TEAM_LEADER', 'HR_MANAGER'), reviewAttendanceCorrection);

module.exports = router;
