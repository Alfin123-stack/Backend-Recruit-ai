const router = require("express").Router();
const authMiddleware = require("../middleware/authMiddleware");

// Dipakai frontend (fetchUserProfile) -- sebelumnya endpoint ini dipanggil tetapi tidak pernah ada.
router.get("/me", authMiddleware, (req, res) => {
  const { id, email, full_name, role } = req.user;
  res.json({ id, email, full_name: full_name ?? null, role });
});

module.exports = router;
