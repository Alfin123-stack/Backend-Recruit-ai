// Self-scheduling: HR menawarkan beberapa slot, kandidat memilih satu -> interview terjadwal otomatis.
const slotRepo = require("../repositories/slotOfferRepository");
const applicationRepository = require("../repositories/applicationRepository");
const companyRepository = require("../repositories/companyRepository");
const interviewRepository = require("../repositories/interviewRepository");
const { assertApplicationOwnedByHR } = require("./applicationService");
const { createNotification } = require("../controllers/notificationController");
const { notifyCompanyHr } = require("./hrNotify");
const { ForbiddenError, NotFoundError, ValidationError, ConflictError, AppError } = require("../utils/errors");
const logger = require("../utils/logger");

const missingTable = (e) => !!e && (e.code === "42P01" || e.code === "PGRST205");
const DAY = 24 * 3600 * 1000;

function normalizeSlots(slots, now = Date.now()) {
  const times = [...new Set(slots.map((s) => new Date(s).getTime()))];
  if (times.some((t) => Number.isNaN(t))) throw new ValidationError("Format waktu slot tidak valid");
  if (times.length < 1 || times.length > 10) throw new ValidationError("Berikan 1–10 slot waktu");
  if (times.some((t) => t <= now + 30 * 60000)) throw new ValidationError("Semua slot harus minimal 30 menit dari sekarang");
  if (times.some((t) => t > now + 60 * DAY)) throw new ValidationError("Slot maksimal 60 hari ke depan");
  return times.sort((a, b) => a - b).map((t) => new Date(t).toISOString());
}

async function createOffer(hrId, payload) {
  await assertApplicationOwnedByHR(hrId, payload.application_id);
  const { data: app } = await applicationRepository.findForStatusChange(payload.application_id);
  if (!["shortlisted", "interview"].includes(app.status)) {
    throw new ConflictError("Slot interview hanya bisa ditawarkan untuk kandidat berstatus shortlisted atau interview.");
  }

  const { data: open, error: openErr } = await slotRepo.findOpenByApplication(payload.application_id);
  if (openErr && missingTable(openErr)) throw new AppError("Fitur self-scheduling membutuhkan migrasi database terbaru", 501);
  // Tawaran lama yang SEMUA slotnya sudah lewat otomatis dibatalkan (kalau tidak, indeks "satu tawaran terbuka per
  // lamaran" akan mengunci HR selamanya bila kandidat tidak pernah memilih).
  const now = Date.now();
  const live = [];
  for (const o of open || []) {
    const expired = (o.slots || []).every((s) => new Date(s).getTime() <= now);
    if (expired) await slotRepo.transitionIfOpen(o.id, { status: "cancelled" });
    else live.push(o);
  }
  if (live.length) throw new ConflictError("Masih ada tawaran slot yang belum dipilih untuk kandidat ini. Batalkan dulu bila ingin mengganti.");

  const slots = normalizeSlots(payload.slots);
  const { data, error } = await slotRepo.insert({
    application_id: payload.application_id,
    created_by: hrId,
    slots,
    duration_minutes: payload.duration_minutes || 60,
    type: payload.type || "online",
    location: payload.location || null,
    notes: payload.notes || null,
    status: "open",
  });
  if (error) throw error;

  await createNotification(
    app.candidate_id,
    "interview",
    "Choose your interview time 🗓️",
    `The company offered ${slots.length} interview time option${slots.length === 1 ? "" : "s"} for ${app.jobs?.title || "this position"}. Pick the one that suits you best.`,
    { application_id: payload.application_id, job_title: app.jobs?.title, slot_offer_id: data.id },
  );
  return data;
}

async function listMine(candidateId) {
  const { data, error } = await slotRepo.listForCandidate(candidateId);
  if (error) {
    if (missingTable(error)) return [];
    throw error;
  }
  return (data || []).map((o) => ({
    id: o.id,
    application_id: o.application_id,
    job_title: o.applications?.jobs?.title || null,
    company_name: o.applications?.jobs?.companies?.name || null,
    slots: (o.slots || []).filter((s) => new Date(s).getTime() > Date.now()),
    duration_minutes: o.duration_minutes,
    type: o.type,
    location: o.location,
    notes: o.notes,
  }));
}

async function listForHr(hrId) {
  const company = await companyRepository.findByHrId(hrId);
  if (!company) return [];
  const { data, error } = await slotRepo.listForCompany(company.id);
  if (error) {
    if (missingTable(error)) return [];
    throw error;
  }
  return data || [];
}

async function pick(candidateId, offerId, slot) {
  const { data: offer, error } = await slotRepo.findById(offerId);
  if (error || !offer) throw new NotFoundError("Tawaran jadwal tidak ditemukan");
  if (offer.applications?.candidate_id !== candidateId) throw new ForbiddenError();
  if (offer.status !== "open") throw new ConflictError("Tawaran jadwal ini sudah tidak aktif.");

  const chosen = new Date(slot).getTime();
  if (Number.isNaN(chosen) || !offer.slots.some((s) => new Date(s).getTime() === chosen)) {
    throw new ValidationError("Slot yang dipilih tidak ada di tawaran");
  }
  if (chosen <= Date.now()) throw new ConflictError("Slot tersebut sudah lewat. Minta HR menawarkan jadwal baru.");
  const chosenIso = new Date(chosen).toISOString();

  // Atomik: dua tab/dua klik tidak bisa memilih dua kali.
  const { data: claimed, error: claimErr } = await slotRepo.transitionIfOpen(offerId, { status: "picked", picked_slot: chosenIso });
  if (claimErr) throw claimErr;
  if (!claimed) throw new ConflictError("Tawaran jadwal ini baru saja dipilih.");

  // Sama seperti createInterview: bila lamaran sudah punya interview (mis. dibatalkan/selesai), interview itu
  // diperbarui -- bukan menambah baris kedua.
  const interviewPayload = {
    scheduled_at: chosenIso,
    type: offer.type,
    location: offer.location,
    notes: offer.notes,
    duration_minutes: offer.duration_minutes,
    status: "scheduled",
  };
  const existing = await interviewRepository.findLatestByApplicationId(offer.application_id);
  const { data: interview, error: ivErr } = existing
    ? await interviewRepository.updateInterviewById(existing.id, interviewPayload)
    : await interviewRepository.insertInterview(offer.application_id, interviewPayload);
  if (ivErr || !interview) {
    // Kompensasi: kembalikan tawaran ke "open" agar kandidat bisa mencoba lagi.
    await slotRepo.update(offerId, { status: "open", picked_slot: null });
    logger.error({ err: ivErr, offerId }, "Gagal membuat interview dari slot yang dipilih");
    throw new AppError("Gagal menjadwalkan interview, coba lagi.", 500);
  }
  await slotRepo.update(offerId, { interview_id: interview.id });

  if (offer.applications?.status === "shortlisted") {
    const res = await applicationRepository.updateStatusIf(offer.application_id, "shortlisted", "interview");
    if (!res.error && res.data) {
      await applicationRepository.insertStatusHistory({ application_id: offer.application_id, from_status: "shortlisted", to_status: "interview", changed_by: candidateId, reason: "candidate picked an interview slot" }).catch(() => {});
    }
  }

  const jobTitle = offer.applications?.jobs?.title || "this position";
  const when = new Date(chosenIso).toLocaleString("en-US", { dateStyle: "full", timeStyle: "short", timeZone: "Asia/Jakarta" });
  const hrId = offer.applications?.jobs?.companies?.hr_id;
  if (hrId || offer.applications?.jobs?.company_id) {
    await notifyCompanyHr(offer.applications?.jobs?.company_id, hrId, "interview", "Candidate picked a time ✅", `The candidate picked ${when} (WIB) for the ${jobTitle} interview.`, { application_id: offer.application_id, job_title: jobTitle });
  }
  await createNotification(candidateId, "interview", "Interview scheduled ✅", `Your ${jobTitle} interview is scheduled for ${when} (WIB).`, { application_id: offer.application_id, job_title: jobTitle });

  return { ok: true, interview_id: interview.id, scheduled_at: chosenIso };
}

async function cancel(hrId, offerId) {
  const { data: offer, error } = await slotRepo.findById(offerId);
  if (error || !offer) throw new NotFoundError("Tawaran jadwal tidak ditemukan");
  const company = await companyRepository.findByHrId(hrId);
  if (!company || offer.applications?.jobs?.company_id !== company.id) throw new ForbiddenError();
  const { data, error: e2 } = await slotRepo.transitionIfOpen(offerId, { status: "cancelled" });
  if (e2) throw e2;
  if (!data) throw new ConflictError("Tawaran ini sudah tidak aktif.");
  return { ok: true };
}

module.exports = { createOffer, listMine, listForHr, pick, cancel, normalizeSlots };
