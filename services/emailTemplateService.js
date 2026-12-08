const repo = require("../repositories/emailTemplateRepository");
const companyRepository = require("../repositories/companyRepository");
const { ForbiddenError, NotFoundError, ValidationError, AppError } = require("../utils/errors");

const TYPES = ["offer", "rejection", "onboarding"];
// Placeholder yang boleh dipakai per jenis email (typo seperti {{nama}} ditolak saat disimpan, bukan terkirim mentah).
const COMMON = ["candidate_name", "job_title", "company_name"];
const PLACEHOLDERS = {
  offer: [...COMMON, "salary", "start_date", "expires_at", "accept_url", "decline_url", "notes"],
  rejection: [...COMMON, "feedback"],
  onboarding: [...COMMON, "start_date", "notes"],
};

const missing = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205");

async function companyOf(hrId) {
  const company = await companyRepository.findByHrId(hrId);
  if (!company) throw new ForbiddenError();
  return company;
}

function validateTemplate(type, subject, body) {
  if (!TYPES.includes(type)) throw new ValidationError("Jenis template tidak dikenal");
  const used = new Set([...`${subject}\n${body}`.matchAll(/{{\s*([a-z_]+)\s*}}/g)].map((m) => m[1]));
  const unknown = [...used].filter((u) => !PLACEHOLDERS[type].includes(u));
  if (unknown.length) {
    throw new ValidationError(`Placeholder tidak dikenal: ${unknown.map((u) => `{{${u}}}`).join(", ")}. Yang tersedia: ${PLACEHOLDERS[type].map((u) => `{{${u}}}`).join(", ")}`);
  }
}

async function listTemplates(hrId) {
  const company = await companyOf(hrId);
  const { data, error } = await repo.list(company.id);
  if (error) {
    if (missing(error)) return { templates: [], placeholders: PLACEHOLDERS };
    throw error;
  }
  return { templates: data || [], placeholders: PLACEHOLDERS };
}

async function getTemplate(hrId, type) {
  if (!TYPES.includes(type)) throw new ValidationError("Jenis template tidak dikenal");
  const company = await companyOf(hrId);
  const { data, error } = await repo.get(company.id, type);
  if (error && !missing(error)) throw error;
  if (!data) throw new NotFoundError("Template khusus belum dibuat (pakai bawaan)");
  return data;
}

async function saveTemplate(hrId, type, { subject, body }) {
  validateTemplate(type, subject, body);
  const company = await companyOf(hrId);
  const { data, error } = await repo.upsert({ company_id: company.id, type, subject: subject.trim(), body: body.trim(), updated_by: hrId });
  if (error) {
    if (missing(error)) throw new AppError("Fitur template email membutuhkan migrasi database terbaru", 501);
    throw error;
  }
  return data;
}

async function resetTemplate(hrId, type) {
  if (!TYPES.includes(type)) throw new ValidationError("Jenis template tidak dikenal");
  const company = await companyOf(hrId);
  const { error } = await repo.remove(company.id, type);
  if (error && !missing(error)) throw error;
  return { ok: true };
}

module.exports = { listTemplates, getTemplate, saveTemplate, resetTemplate, validateTemplate, PLACEHOLDERS, TYPES };
