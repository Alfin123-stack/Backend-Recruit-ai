const router = require("express").Router();
const { chat } = require("../controllers/chatController");
const authMiddleware = require("../middleware/authMiddleware");
const validate = require("../middleware/validate");
const { aiLimiter, aiDailyQuota } = require("../middleware/rateLimiters");
const { chatSchema } = require("../validators/aiValidator");

// POST /api/chat  Body: { message, conversationHistory: [{role:'user'|'assistant', content}] }
// aiLimiter dipasang SETELAH login supaya batasnya dihitung per akun (bukan per IP).
router.post("/", authMiddleware, aiLimiter, validate(chatSchema), aiDailyQuota, chat);

module.exports = router;
