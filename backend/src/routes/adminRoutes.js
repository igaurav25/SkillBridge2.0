const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const {
  getAdminStats,
  getAllUsers,
  updateUserStatus,
  deleteUser,
  getAllJobsAdmin,
  updateJobStatusAdmin,
  deleteJobAdmin,
  getAllCompaniesAdmin,
  toggleCompanyVerification,
  getReportsAdmin,
  updateReportStatus,
  actionReportAdmin,
  getAllApplicationsAdmin,
  getAuditLogs,
  getAdminProfile,
  updateAdminProfile,
  requestAdminEmailChange,
  verifyAdminEmailChange,
  cancelAdminEmailChange,
  updateAdminPassword,
  getMLSystemMonitoring,
} = require('../controllers/adminController');
const { protect } = require('../middleware/authMiddleware');
const { authorize, authorizeSuperAdmin } = require('../middleware/roleMiddleware');

// The product has one owner account; ordinary admin-role records are not sufficient.
router.use(protect, authorize('admin'), authorizeSuperAdmin);

router.get('/profile', getAdminProfile);
router.put('/profile', updateAdminProfile);
const adminEmailChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many email verification attempts. Try again in 15 minutes.' },
});
router.post('/profile/email-change/request', adminEmailChangeLimiter, requestAdminEmailChange);
router.post('/profile/email-change/verify', adminEmailChangeLimiter, verifyAdminEmailChange);
router.post('/profile/email-change/cancel', adminEmailChangeLimiter, cancelAdminEmailChange);
router.put('/password', updateAdminPassword);

router.get('/stats', getAdminStats);
router.get('/users', getAllUsers);
router.put('/users/:id/status', updateUserStatus);
router.delete('/users/:id', deleteUser);

router.get('/jobs', getAllJobsAdmin);
router.put('/jobs/:id/status', updateJobStatusAdmin);
router.delete('/jobs/:id', deleteJobAdmin);

router.get('/companies', getAllCompaniesAdmin);
router.put('/companies/:id/verify', toggleCompanyVerification);

router.get('/reports', getReportsAdmin);
router.put('/reports/:id/status', updateReportStatus);
router.post('/reports/:id/action', actionReportAdmin);

router.get('/applications', getAllApplicationsAdmin);
router.get('/audit-logs', getAuditLogs);
router.get('/ml-monitoring', getMLSystemMonitoring);

module.exports = router;

