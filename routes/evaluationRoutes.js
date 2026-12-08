const router = require("express").Router();
const {
  createEvaluation,
  getEvaluationsByApplication,
} = require("../controllers/evaluationController");
const authMiddleware = require("../middleware/authMiddleware");
const checkRole = require("../middleware/roleMiddleware");
const validate = require("../middleware/validate");
const { evaluationSchema } = require("../validators/interviewValidator");

router.post("/", authMiddleware, checkRole("hr"), validate(evaluationSchema), createEvaluation); // HR simpan evaluasi
router.get("/application/:applicationId", authMiddleware, getEvaluationsByApplication); // HR & candidate lihat

module.exports = router;