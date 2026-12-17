const express = require('express');
const { getOffice, updateOffice } = require('../controllers/officeController');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, getOffice);
router.put('/', requireAuth, requireRole('HR_MANAGER'), updateOffice);

module.exports = router;
