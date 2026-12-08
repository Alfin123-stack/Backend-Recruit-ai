const crypto = require("crypto");
const logger = require("../utils/logger");
const { translate, pickLang } = require("../utils/i18n");

// ID per request (X-Request-Id) + logger anak, supaya satu request bisa dilacak lintas log.
module.exports = (req, res, next) => {
  const incoming = req.headers["x-request-id"];
  req.id = typeof incoming === "string" && /^[\w.-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  req.log = logger.child({ reqId: req.id });

  // Terjemahkan pesan error di satu titik. Default Inggris; `X-Lang: id` mempertahankan pesan Indonesia.
  req.lang = pickLang(req.headers["x-lang"]);
  if (req.lang === "en") {
    const json = res.json.bind(res);
    res.json = (body) => {
      if (body && typeof body === "object" && typeof body.error === "string") {
        body = { ...body, error: translate(body.error, "en") };
        if (Array.isArray(body.details)) {
          body.details = body.details.map((d) => ({ ...d, message: translate(d.message, "en") }));
        }
      }
      return json(body);
    };
  }
  const started = Date.now();
  res.on("finish", () => {
    req.log.info({ method: req.method, path: String(req.originalUrl || req.url).split("?")[0], status: res.statusCode, ms: Date.now() - started, userId: req.user?.id }, "request");
  });
  next();
};
