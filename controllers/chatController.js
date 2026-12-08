const { processChat } = require("../services/chatService");

exports.chat = async (req, res, next) => {
  try {
    const { message, conversationHistory } = req.body;
    const reply = await processChat(message, req.user.role, conversationHistory, req.user.id);
    res.json({ reply });
  } catch (err) {
    next(err);
  }
};
