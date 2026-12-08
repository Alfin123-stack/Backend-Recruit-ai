// Talent pool, catatan/tag, aksi massal, self-scheduling, template email.
const router = require("express").Router();
const authMiddleware = require("../middleware/authMiddleware");
const checkRole = require("../middleware/roleMiddleware");
const validate = require("../middleware/validate");
const talent = require("../services/talentService");
const slots = require("../services/slotOfferService");
const templates = require("../services/emailTemplateService");
const v = require("../validators/featureValidator");

const wrap = (fn) => async (req, res, next) => {
  try {
    const out = await fn(req);
    if (out !== undefined) res.json(out);
  } catch (err) {
    next(err);
  }
};
const hr = [authMiddleware, checkRole("hr")];
const cand = [authMiddleware, checkRole("candidate")];

// ── Talent pool ──
router.get("/talent-pool", ...hr, wrap((req) => talent.searchTalentPool(req.user.id, req.query)));

// ── Aksi massal ──
router.post("/applications/bulk-status", ...hr, validate(v.bulkStatusSchema), wrap((req) => talent.bulkUpdateStatus(req.user.id, req.body.ids, req.body.status, req.body.skipStatusNotification)));

// ── Catatan & tag ──
router.get("/applications/:id/notes", ...hr, wrap((req) => talent.listNotes(req.user.id, req.params.id)));
router.post("/applications/:id/notes", ...hr, validate(v.noteSchema), wrap(async (req) => talent.addNote(req.user.id, req.params.id, req.body.body)));
router.delete("/applications/:id/notes/:noteId", ...hr, wrap((req) => talent.deleteNote(req.user.id, req.params.id, req.params.noteId)));
router.put("/applications/:id/tags", ...hr, validate(v.tagsSchema), wrap((req) => talent.setTags(req.user.id, req.params.id, req.body.tags)));

// ── Self-scheduling ──
router.post("/slot-offers", ...hr, validate(v.slotOfferSchema), wrap(async (req) => slots.createOffer(req.user.id, req.body)));
router.get("/slot-offers/company", ...hr, wrap((req) => slots.listForHr(req.user.id)));
router.delete("/slot-offers/:id", ...hr, wrap((req) => slots.cancel(req.user.id, req.params.id)));
router.get("/slot-offers/mine", ...cand, wrap((req) => slots.listMine(req.user.id)));
router.post("/slot-offers/:id/pick", ...cand, validate(v.slotPickSchema), wrap((req) => slots.pick(req.user.id, req.params.id, req.body.slot)));

// ── Template email ──
router.get("/email-templates", ...hr, wrap((req) => templates.listTemplates(req.user.id)));
router.get("/email-templates/:type", ...hr, wrap((req) => templates.getTemplate(req.user.id, req.params.type)));
router.put("/email-templates/:type", ...hr, validate(v.emailTemplateSchema), wrap((req) => templates.saveTemplate(req.user.id, req.params.type, req.body)));
router.delete("/email-templates/:type", ...hr, wrap((req) => templates.resetTemplate(req.user.id, req.params.type)));

module.exports = router;
