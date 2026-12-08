const router = require("express").Router();
const {
  getHRApplications,
  exportHRApplications,
  updateApplicationStatus,
  applyJob,
  getMyApplications,
  checkApplied,
  createOfferToken,
  updateOfferStatus,
  updateOnboardingSent,
  getCvUrl,
  getStatusHistory,
  getAnalysis,
  reanalyze,
  requestReview,
} = require("../controllers/applicationController");
const authMiddleware = require("../middleware/authMiddleware");
const offerAuthMiddleware = require("../middleware/offerAuthMiddleware");
const checkRole = require("../middleware/roleMiddleware");
const validate = require("../middleware/validate");
const { aiLimiter, aiDailyQuota } = require("../middleware/rateLimiters");
const {
  applyJobSchema,
  updateStatusSchema,
  offerTokenSchema,
  offerStatusSchema,
  onboardingSentSchema,
  requestReviewSchema,
} = require("../validators/applicationValidator");

router.get("/hr", authMiddleware, checkRole("hr"), getHRApplications);
router.get("/hr/export.csv", authMiddleware, checkRole("hr"), exportHRApplications);
router.post("/apply", authMiddleware, checkRole("candidate"), aiLimiter, validate(applyJobSchema), aiDailyQuota, applyJob);
router.get("/my", authMiddleware, getMyApplications);
router.get("/check/:job_id", authMiddleware, checkApplied);

router.put("/:id/status", authMiddleware, checkRole("hr"), validate(updateStatusSchema), updateApplicationStatus);
router.get("/:id/cv-url", authMiddleware, getCvUrl);
router.get("/:id/history", authMiddleware, getStatusHistory);
router.get("/:id/analysis", authMiddleware, getAnalysis);
// Analisis ulang memanggil AI: dibatasi juga per hari (sebelumnya hanya per menit -> bisa dipakai membakar kuota).
router.post("/:id/reanalyze", authMiddleware, aiLimiter, aiDailyQuota, reanalyze);
router.post("/:id/request-review", authMiddleware, checkRole("candidate"), validate(requestReviewSchema), requestReview);

router.post("/:id/offer-token", authMiddleware, checkRole("hr"), validate(offerTokenSchema), createOfferToken);
router.put("/:id/offer", offerAuthMiddleware, validate(offerStatusSchema), updateOfferStatus);
// authMiddleware biasa (bukan offerAuthMiddleware): hanya HR yang login, bukan kandidat via link email.
router.put("/:id/onboarding-sent", authMiddleware, checkRole("hr"), validate(onboardingSentSchema), updateOnboardingSent);

module.exports = router;
