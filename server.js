require("dotenv").config();
require("./config/env"); // validasi env wajib -- app gagal start kalau ada yang kosong

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const hpp = require("hpp");
const sanitize = require("./middleware/sanitize");
const requestContext = require("./middleware/requestContext");
const logger = require("./utils/logger");

const jobRoutes = require("./routes/jobRoutes");
const aiRoutes = require("./routes/aiRoutes");
const applicationRoutes = require("./routes/applicationRoutes");
const companyRoutes = require("./routes/companyRoutes");
const companyMemberRoutes = require("./routes/companyMemberRoutes");
const interviewRoutes = require("./routes/interviewRoutes");
const savedJobRoutes = require("./routes/savedJobRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const cvAnalysisRoutes = require("./routes/cvAnalysisRoutes");
const chatRoutes = require("./routes/chatRoutes");
const evaluationRoutes = require("./routes/evaluationRoutes");
const meRoutes = require("./routes/meRoutes");
const authRoutes = require("./routes/authRoutes");
const cronRoutes = require("./routes/cronRoutes");
const featureRoutes = require("./routes/featureRoutes");
const app = express();

// ======================
// TRUST PROXY
// ======================
// FIX (security): wajib di-set karena app ini jalan di belakang proxy
// (Vercel). Tanpa ini, express-rate-limit & req.ip bisa salah baca IP asli
// client (semua request dianggap dari 1 IP yang sama = rate limit rusak).
app.set("trust proxy", 1);

// ======================
// MIDDLEWARE GLOBAL
// ======================
app.use(requestContext);
app.use(helmet());

// FIX (security): CORS sebelumnya origin: "*" (izinkan domain manapun).
// Sekarang di-whitelist ke domain frontend yang memang butuh akses.
// Tambahkan domain lain lewat env FRONTEND_URLS (pisah koma) kalau perlu,
// misal untuk preview deployment Vercel.
const allowedOrigins = [
  "http://localhost:3000",
  ...(process.env.FRONTEND_URLS ? process.env.FRONTEND_URLS.split(",").map((s) => s.trim()) : []),
];

app.use(
  cors({
    origin: (origin, callback) => {
      // origin undefined = request tanpa header Origin (server-to-server, curl, Postman) — izinkan
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      // Origin tidak diizinkan: cukup TANPA header CORS (browser yang memblokir). Sebelumnya melempar error -> 500 + log berisik.
      return callback(null, false);
    },
  }),
);

// Batas body 100kb (default) dipertahankan; CV tidak lagi dikirim sebagai JSON besar selain teks <=15rb karakter.
app.use(express.json({ limit: "200kb" }));

// FIX (security): cegah HTTP Parameter Pollution, misal ?status=a&status=b
app.use(hpp());

// FIX (security): sanitasi XSS untuk semua field string di body (defense-in-depth,
// selain validasi Zod yang sudah membatasi field & tipe data)
app.use(sanitize);

// ======================
// RATE LIMIT
// ======================
// Limit umum untuk semua endpoint
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

// Limit khusus endpoint AI (aiLimiter) dipasang di dalam routes/aiRoutes.js, chatRoutes.js dan applicationRoutes.js,
// SETELAH login, supaya dihitung per akun (bukan per IP).

// ======================
// TEST ROUTE
// ======================
app.get("/", (req, res) => {
  res.send("API Running 🚀");
});

// Health check untuk uptime monitor (tidak menyentuh DB/AI -> murah dan aman dipanggil sering).
app.get("/health", (req, res) => {
  res.json({ status: "ok", uptime: Math.round(process.uptime()), time: new Date().toISOString() });
});

// ======================
// ROUTES
// ======================
app.use("/api/chat", chatRoutes);
app.use("/api/jobs", jobRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api", featureRoutes); // talent-pool, bulk-status, notes/tags, slot-offers, email-templates (sebelum /api/applications)
app.use("/api/applications", applicationRoutes);
app.use("/api/companies/members", companyMemberRoutes); // sebelum /api/companies (hindari bentrok "/:id")
app.use("/api/companies", companyRoutes);
app.use("/api/interviews", interviewRoutes);
app.use("/api/saved-jobs", savedJobRoutes);
app.use("/api/cv-analysis", cvAnalysisRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/evaluations", evaluationRoutes);
app.use("/api/me", meRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/cron", cronRoutes);

// ======================
// 404 HANDLER
// ======================
// Route yang tidak match apapun di atas -> 404 rapi (bukan HTML default Express)
app.use((req, res) => {
  res.status(404).json({ error: "Endpoint tidak ditemukan" });
});

// ======================
// ERROR HANDLER TERPUSAT
// ======================
// WAJIB paling akhir, setelah semua routes. 4 parameter (err, req, res, next)
// supaya Express mengenalinya sebagai error-handling middleware.
const errorHandler = require("./middleware/errorHandler");
app.use(errorHandler);

// ======================
// EXPORT UNTUK VERCEL (SERVERLESS)
// ======================
module.exports = app;

// ======================
// LOCAL DEVELOPMENT ONLY
// ======================
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    logger.info({ port: PORT }, "Server running");
  });
}
