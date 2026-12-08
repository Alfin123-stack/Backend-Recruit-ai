const router = require("express").Router();
const { z } = require("zod");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const account = require("../services/accountService");

// Hak subjek data (UU PDP): akses/ekspor dan penghapusan data pribadi.
router.get("/export", authMiddleware, async (req, res, next) => {
  try {
    const data = await account.exportMyData(req.user);
    res.set("Content-Disposition", 'attachment; filename="data-saya.json"');
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.delete("/", authMiddleware, validate(z.object({ confirm: z.string() }).strict()), async (req, res, next) => {
  try {
    res.json(await account.deleteMyAccount(req.user, req.body.confirm));
  } catch (err) {
    next(err);
  }
});

module.exports = router;
