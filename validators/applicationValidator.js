const { z } = require("zod");
const { VALID_STATUSES } = require("../services/applicationStatus");

// Client TIDAK lagi mengirim hasil analisis/skor: server yang menganalisis CV dan menghitung matching.
// `analysis` lama dari frontend versi sebelumnya diterima tapi DIABAIKAN (tidak pernah disimpan).
const applyJobSchema = z
  .object({
    job_id: z.string().uuid("job_id harus UUID valid"),
    cv_path: z.string().min(3).max(500).optional(),
    cv_url: z.string().url("cv_url harus URL valid").max(1000).optional(),
    consent: z.literal(true, { error: "Persetujuan pemrosesan data wajib diberikan" }),
    analysis: z.unknown().optional(),
  })
  .strict()
  .refine((v) => v.cv_path || v.cv_url, { message: "File CV wajib diunggah", path: ["cv_path"] })
  .transform(({ analysis, ...rest }) => rest);

const updateStatusSchema = z.object({
  status: z.enum(VALID_STATUSES, { error: "Status tidak valid" }),
  skipStatusNotification: z.boolean().optional(),
  salary: z.union([z.string().max(100), z.number()]).nullish(),
  start_date: z.string().max(40).nullish(),
  notes: z.string().max(20000).nullish(), // rich text (HTML) dari offer/onboarding
  expires_at: z.string().max(40).nullish(),
  accept_url: z.string().max(2000).nullish(),
  decline_url: z.string().max(2000).nullish(),
});

const offerTokenSchema = z.object({ expires_at: z.string().min(8).max(40) }).strict();

const offerStatusSchema = z
  .object({ offer_status: z.enum(["accepted", "declined"]), token: z.string().max(2000).optional() })
  .strict();

const onboardingSentSchema = z.object({ onboarding_sent: z.boolean() }).strict();

const requestReviewSchema = z.object({ message: z.string().max(1000).optional() }).strict();

module.exports = {
  requestReviewSchema, applyJobSchema, updateStatusSchema, offerTokenSchema, offerStatusSchema, onboardingSentSchema };
