const router = require("express").Router();
const { z } = require("zod");
const authMiddleware = require("../middleware/authMiddleware");
const checkRole = require("../middleware/roleMiddleware");
const validate = require("../middleware/validate");
const members = require("../services/companyMemberService");

const addSchema = z.object({ email: z.string().email().max(254) }).strict();

// Diletakkan sebelum /api/companies agar tidak tertangkap route "/:id".
router.get("/", authMiddleware, checkRole("hr"), async (req, res, next) => {
  try {
    res.json(await members.listMembers(req.user.id));
  } catch (err) {
    next(err);
  }
});
router.post("/", authMiddleware, checkRole("hr"), validate(addSchema), async (req, res, next) => {
  try {
    res.status(201).json(await members.addMember(req.user.id, req.body.email));
  } catch (err) {
    next(err);
  }
});
router.delete("/:userId", authMiddleware, checkRole("hr"), async (req, res, next) => {
  try {
    res.json(await members.removeMember(req.user.id, req.params.userId));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
