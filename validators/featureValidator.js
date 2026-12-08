const { z } = require("zod");

const uuid = z.string().uuid();

const bulkStatusSchema = z.object({
  ids: z.array(uuid).min(1).max(50),
  status: z.enum(["review", "shortlisted", "rejected", "applied"]), // aksi massal hanya untuk tahap awal; tahap lanjut (offer/hired) selalu satu per satu
  skipStatusNotification: z.boolean().optional(),
}).strict();

const tagsSchema = z.object({ tags: z.array(z.string().min(1).max(30)).max(10) }).strict();
const noteSchema = z.object({ body: z.string().min(1).max(2000) }).strict();

const slotOfferSchema = z.object({
  application_id: uuid,
  slots: z.array(z.string().min(8).max(40)).min(1).max(10),
  duration_minutes: z.coerce.number().int().min(15).max(480).optional(),
  type: z.enum(["online", "onsite"]).optional(),
  location: z.string().max(500).nullish(),
  notes: z.string().max(2000).nullish(),
}).strict();
const slotPickSchema = z.object({ slot: z.string().min(8).max(40) }).strict();

const emailTemplateSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(5000),
}).strict();

module.exports = { bulkStatusSchema, tagsSchema, noteSchema, slotOfferSchema, slotPickSchema, emailTemplateSchema };
