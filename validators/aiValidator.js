const { z } = require("zod");

const analyzeSchema = z
  .object({
    text: z.string({ error: "Teks CV tidak ditemukan" }).min(1, "Teks CV tidak ditemukan").max(15000, "Teks CV terlalu panjang (maks 15.000 karakter)"),
    jobDescription: z.string().max(6000).optional(),
  })
  .strip();

const chatSchema = z.object({
  message: z.string().trim().min(1, "Message tidak boleh kosong").max(2000, "Pesan terlalu panjang (maks 2.000 karakter)"),
  conversationHistory: z
    // Balasan asisten bisa > 2000 karakter; riwayat dipotong (bukan ditolak) agar chat tidak macet setelah jawaban panjang.
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(20000).transform((s) => s.slice(0, 3000)) }))
    .max(40)
    .default([])
    .transform((h) => h.slice(-10)),
});

const saveAnalysisSchema = z.object({
  resume_score: z.coerce.number().min(0).max(100),
  ats_score: z.coerce.number().min(0).max(100),
  overall_score: z.coerce.number().min(0).max(100),
  impact_score: z.coerce.number().min(0).max(100).nullish(),
  readability_score: z.coerce.number().min(0).max(100).nullish(),
  experience_level: z.string().max(40).nullish(),
  job_title: z.string().max(160).nullish(),
  ai_summary: z.string().max(2000).nullish(),
  extracted_skills: z.array(z.unknown()).max(80).optional(),
  categories: z.array(z.unknown()).max(20).optional(),
  strengths: z.array(z.string().max(500)).max(20).optional(),
  improvements: z.array(z.string().max(500)).max(20).optional(),
  ats_checks: z.array(z.unknown()).max(30).nullish(),
  line_feedback: z.array(z.unknown()).max(30).nullish(),
  writing_suggestions: z.array(z.unknown()).max(30).nullish(),
  file_name: z.string().max(255).nullish(),
});

module.exports = { analyzeSchema, chatSchema, saveAnalysisSchema };
