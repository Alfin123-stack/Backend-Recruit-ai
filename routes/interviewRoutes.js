const router = require("express").Router();
const {
  getHRInterviews,
  getShortlistedCandidates,
  createInterview,
  updateInterview,
  getMyInterviews,
  getInterviewIcs,
} = require("../controllers/interviewController");

const authMiddleware = require("../middleware/authMiddleware");
const checkRole = require("../middleware/roleMiddleware");
const validate = require("../middleware/validate");
const { createInterviewSchema, updateInterviewSchema } = require("../validators/interviewValidator");

// Semua route butuh auth
router.get("/", authMiddleware, checkRole("hr"), getHRInterviews); // semua interview milik HR
router.get("/shortlisted", authMiddleware, checkRole("hr"), getShortlistedCandidates); // kandidat shortlisted belum dijadwalkan
router.post("/", authMiddleware, checkRole("hr"), validate(createInterviewSchema), createInterview); // buat jadwal interview
router.get("/my", authMiddleware, getMyInterviews); // jadwal interview kandidat (candidate)
router.get("/:id/ics", authMiddleware, getInterviewIcs); // undangan kalender (.ics)
router.put("/:id", authMiddleware, checkRole("hr"), validate(updateInterviewSchema), updateInterview); // update status/detail interview

module.exports = router;
