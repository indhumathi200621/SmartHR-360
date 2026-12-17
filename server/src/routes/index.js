const express = require('express');
const { getHealth } = require('../controllers/healthController');
const authRoutes = require('./authRoutes');
const dashboardRoutes = require('./dashboardRoutes');
const officeRoutes = require('./officeRoutes');
const employeeRoutes = require('./employeeRoutes');
const teamRoutes = require('./teamRoutes');
const attendanceRoutes = require('./attendanceRoutes');
const leaveRoutes = require('./leaveRoutes');
const adminRoutes = require('./adminRoutes');
const notificationRoutes = require('./notificationRoutes');
const reportRoutes = require('./reportRoutes');

const router = express.Router();

router.get('/health', getHealth);
router.use('/auth', authRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/office', officeRoutes);
router.use('/employees', employeeRoutes);
router.use('/teams', teamRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/leave', leaveRoutes);
router.use('/admin', adminRoutes);
router.use('/notifications', notificationRoutes);
router.use('/reports', reportRoutes);

module.exports = router;
