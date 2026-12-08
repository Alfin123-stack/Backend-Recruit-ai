const router = require("express").Router();
const {
  getLatestAnalysis,
  saveAnalysis,
} = require("../controllers/cvAnalysisController");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { saveAnalysisSchema } = require("../validators/aiValidator");

router.get("/latest", authMiddleware, getLatestAnalysis); // ambil analisis terakhir
router.post("/", authMiddleware, validate(saveAnalysisSchema), saveAnalysis); // simpan hasil analisis baru

module.exports = router;
