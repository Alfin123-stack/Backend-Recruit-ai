const { z } = require("zod");

const isoDate = z.string().refine((v) => !Number.isNaN(new Date(v).getTime()), "Tanggal/waktu tidak valid");

const createInterviewSchema = z.object({
  application_id: z.string().uuid(),
  scheduled_at: isoDate,
  type: z.enum(["online", "onsite"]).optional(),
  location: z.string().max(500).nullish(),
  notes: z.string().max(20000).nullish(), // rich text (HTML)
  round: z.string().max(80).nullish(),
  duration_minutes: z.coerce.number().int().min(5).max(600).nullish(),
  interviewer_name: z.string().max(120).nullish(),
});

const updateInterviewSchema = z.object({
  status: z.enum(["scheduled", "done", "cancelled"]).optional(),
  scheduled_at: isoDate.optional(),
  type: z.enum(["online", "onsite"]).optional(),
  location: z.string().max(500).nullish(),
  notes: z.string().max(20000).nullish(),
});

// Scorecard terstruktur (opsional): kriteria per-penilaian, skala 1-5.
const criterion = z.object({
  name: z.string().min(1).max(80),
  score: z.coerce.number().int().min(1).max(5),
  comment: z.string().max(500).nullish(),
});

const evaluationSchema = z.object({
  application_id: z.string().uuid(),
  interview_id: z.string().uuid().nullish(),
  score: z.coerce.number().int().min(1).max(10),
  recommendation: z.enum(["hire", "reject", "consider"]),
  notes: z.string().max(20000).nullish(), // rich text (HTML)
  criteria: z.array(criterion).max(12).optional(),
  // Wajib diisi bila HR menyimpang dari saran AI (akuntabilitas keputusan manusia).
  override_reason: z.string().max(1000).nullish(),
});

const notificationSchema = z.object({
  type: z.enum(["status_update", "interview", "general", "offer_letter", "rejection"]),
  title: z.string().min(1).max(200),
  message: z.string().min(1).max(2000),
  application_id: z.string().uuid(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const savedJobSchema = z.object({ job_id: z.string().uuid() });

module.exports = { createInterviewSchema, updateInterviewSchema, evaluationSchema, notificationSchema, savedJobSchema };
