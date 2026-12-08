const applicationRepository = require("../repositories/applicationRepository");
const jobRepository = require("../repositories/jobRepository");
const companyRepository = require("../repositories/companyRepository");
const userRepository = require("../repositories/userRepository");
const { createNotification } = require("../controllers/notificationController");
const { sign } = require("../utils/offerToken");
const { NotFoundError, ForbiddenError, ValidationError, ConflictError, AppError } = require("../utils/errors");
const { VALID_STATUSES, assertTransition } = require("./applicationStatus");
const storageService = require("./storageService");
const { extractText } = require("../utils/pdfExtractor");
const { analyzeCv } = require("./analysisService");
const { normalizeCvText } = require("../utils/textSafety");
const logger = require("../utils/logger");
const { notifyCompanyHr } = require("./hrNotify");

// Riwayat status = audit trail. Best-effort: kalau tabel belum dimigrasi, jangan gagalkan aksi utama.
async function recordHistory(applicationId, from, to, changedBy, reason = null) {
  try {
    const { error } = await applicationRepository.insertStatusHistory({
      application_id: applicationId,
      from_status: from,
      to_status: to,
      changed_by: changedBy || null,
      reason,
    });
    if (error && !applicationRepository.isMissingTable(error)) {
      logger.warn({ err: error, applicationId }, "Gagal mencatat riwayat status");
    }
  } catch (err) {
    logger.warn({ err, applicationId }, "Gagal mencatat riwayat status");
  }
}

// Deadline berupa tanggal (YYYY-MM-DD) dianggap berlaku sampai akhir hari WIB.
function isPastDeadline(deadline, now = new Date()) {
  if (!deadline) return false;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(deadline)) ? new Date(`${deadline}T23:59:59+07:00`) : new Date(deadline);
  return !Number.isNaN(d.getTime()) && d < now;
}

// ── Shared ownership check ──────────────────────────────────
// Sebelumnya di-copy-paste manual 3x (updateApplicationStatus,
// createOfferToken, updateOnboardingSent): pastikan application `:id`
// benar-benar milik job di company milik HR yang login. Tanpa ini, HR
// company A bisa memanipulasi data company B cuma dengan ganti :id di URL
// (IDOR). Sekarang jadi satu fungsi, dipanggil di 3 tempat itu.
//
// Return company (dilempar biar caller bisa reuse company.id kalau perlu),
// throw ForbiddenError/NotFoundError kalau tidak valid.
async function assertApplicationOwnedByHR(hrId, applicationId) {
  const company = await companyRepository.findByHrId(hrId);
  if (!company) throw new ForbiddenError();

  const { data: app, error } = await applicationRepository.findWithJobCompany(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");

  if (app.jobs?.company_id !== company.id) throw new ForbiddenError();

  return company;
}

// ── GET HR APPLICATIONS ─────────────────────────────────────
// Satu query (join jobs!inner) menggantikan rantai company -> jobs -> applications.
// Default dibatasi 500 baris; total sebenarnya ada di `total` (dikirim lewat header X-Total-Count).
async function getHRApplications(hrId, { limit = 500, offset = 0, status, job_id } = {}) {
  // Filter dari query string: tolak nilai tak valid dengan 400 (sebelumnya UUID salah -> 500 dari Postgres).
  if (job_id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(job_id))) {
    throw new ValidationError("job_id harus UUID valid");
  }
  if (status && !VALID_STATUSES.includes(status)) throw new ValidationError("Status tidak valid");

  const company = await companyRepository.findByHrId(hrId);
  if (!company) return { items: [], total: 0 };

  const safeLimit = Math.min(Math.max(Number(limit) || 500, 1), 1000);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const { data, error, count } = await applicationRepository.findByCompanyId(company.id, {
    limit: safeLimit,
    offset: safeOffset,
    status,
    jobId: job_id,
  });
  if (error) throw error;
  const rows = data || [];

  const candidateIds = [...new Set(rows.map((a) => a.candidate_id))];
  const users = candidateIds.length ? await userRepository.findByIds(candidateIds) : [];
  const userMap = {};
  users.forEach((u) => {
    userMap[u.id] = u;
  });

  const items = rows.map((a) => ({
    id: a.id,
    status: a.status,
    offer_status: a.offer_status ?? null,
    offer_expires_at: a.offer_expires_at ?? null,
    onboarding_sent: a.onboarding_sent ?? false,
    cv_url: a.cv_url || null,
    tags: a.tags || [],
    created_at: a.created_at,
    candidate_name: userMap[a.candidate_id]?.full_name || userMap[a.candidate_id]?.email || "Kandidat",
    candidate_email: userMap[a.candidate_id]?.email || null,
    job_id: a.jobs?.id,
    job_title: a.jobs?.title,
    company_name: a.jobs?.companies?.name || null,
    resume_score: a.resume_analysis?.resume_score ?? 0,
    matching_score: a.resume_analysis?.matching_score ?? 0,
    extracted_skills: a.resume_analysis?.extracted_skills || [],
  }));
  return { items, total: count ?? items.length };
}

// ── UPDATE APPLICATION STATUS ────────────────────────────────
async function updateApplicationStatus(hrId, applicationId, payload) {
  const {
    status,
    skipStatusNotification,
    salary,
    start_date,
    notes,
    expires_at,
    accept_url,
    decline_url,
  } = payload;

  if (!VALID_STATUSES.includes(status)) {
    throw new ValidationError("Status tidak valid");
  }

  const company = await companyRepository.findByHrId(hrId);
  if (!company) throw new ForbiddenError();

  const { data: current, error: curErr } = await applicationRepository.findForStatusChange(applicationId);
  if (curErr || !current) throw new NotFoundError("Lamaran tidak ditemukan");
  if (current.jobs?.company_id !== company.id) throw new ForbiddenError();

  const sameStatus = current.status === status;
  // Idempoten: status sama = tidak ada perubahan (hindari notifikasi dobel). Pengecualian "offered"
  // karena HR bisa mengirim ulang offer dan kandidat perlu kartu offer yang diperbarui.
  if (sameStatus && status !== "offered") {
    return { id: current.id, status: current.status, candidate_id: current.candidate_id, jobs: { title: current.jobs?.title } };
  }

  assertTransition(current, status);

  let data;
  if (sameStatus) {
    data = { id: current.id, status, candidate_id: current.candidate_id, jobs: { title: current.jobs?.title } };
  } else {
    // Menarik kembali offer yang belum diterima: bersihkan offer_status supaya link email lama tidak lagi berlaku.
    const extra = current.status === "offered" && status !== "hired" ? { offer_status: null } : {};
    const res = await applicationRepository.updateStatusIf(applicationId, current.status, status, extra);
    if (res.error) throw res.error;
    if (!res.data) throw new ConflictError("Status lamaran baru saja berubah. Muat ulang halaman lalu coba lagi.");
    data = res.data;
    await recordHistory(applicationId, current.status, status, hrId);
  }

  const jobTitle = data.jobs?.title || "this position";

  // Notifikasi ke kandidat -- notifMap generik per status.
  const notifMap = {
    review: {
      type: "status_update",
      title: "Your application is under review",
      message: `Your application for ${jobTitle} is being reviewed by the HR team.`,
    },
    shortlisted: {
      type: "status_update",
      title: "You are shortlisted! 🎉",
      message: `Congratulations! Your application for ${jobTitle} moved to the next stage.`,
    },
    interview: {
      type: "status_update",
      title: "Interview scheduled 📅",
      message: `You are scheduled for an interview for ${jobTitle}. Check the details on your dashboard.`,
    },
    rejected: {
      type: "general",
      title: "Application update",
      message: `Your application for ${jobTitle} will not move forward. Don't give up!`,
    },
    offered: {
      type: "offer_letter",
      title: `🎉 Job Offer — ${jobTitle}`,
      message: `You received an offer for ${jobTitle}.${salary ? ` Salary: ${salary}.` : ""} The full offer letter was emailed to you — check your spam/promotions folder if you do not see it in your inbox.`,
    },
  };

  if (notifMap[status] && !skipStatusNotification) {
    const n = notifMap[status];
    const metadata =
      status === "offered"
        ? {
            application_id: applicationId,
            job_title: jobTitle,
            salary: salary ?? null,
            start_date: start_date ?? null,
            notes: notes ?? null,
            expires_at: expires_at ?? null,
            offer_status: "pending",
            accept_url: accept_url ?? null,
            decline_url: decline_url ?? null,
          }
        : { application_id: applicationId, job_title: jobTitle };

    await createNotification(data.candidate_id, n.type, n.title, n.message, metadata);
  }

  // Notifikasi ke HR sendiri (audit-trail record)
  const hrNotifMap = {
    offered: {
      title: "Offer letter sent 📨",
      message: `The offer letter for ${jobTitle} was sent to the candidate.`,
    },
  };

  if (hrNotifMap[status]) {
    const n = hrNotifMap[status];
    await createNotification(hrId, "status_update", n.title, n.message, {
      application_id: applicationId,
      job_title: jobTitle,
    });
  }

  return data;
}

// ── APPLY JOB (candidate) ────────────────────────────────────
// Server yang memegang kebenaran: CV diambil dari storage, teksnya diekstrak di server, analisis AI
// dan skor matching dihitung di server. Skor/analisis kiriman client diabaikan (dulu bisa dipalsukan).
async function applyJob(candidateId, payload) {
  const { job_id, consent } = payload;

  if (!job_id) throw new ValidationError("job_id wajib diisi");
  if (consent !== true) {
    throw new ValidationError("Persetujuan pemrosesan data (termasuk analisis AI) wajib diberikan");
  }

  const job = await jobRepository.findForApply(job_id);
  if (!job || !job.is_active) throw new NotFoundError("Lowongan tidak ditemukan atau sudah ditutup");
  if (isPastDeadline(job.deadline)) throw new AppError("Lowongan sudah melewati batas waktu pendaftaran", 410);

  const existing = await applicationRepository.findByJobAndCandidate(job_id, candidateId);
  if (existing) throw new ConflictError("Kamu sudah melamar ke posisi ini");

  const cvPath = storageService.resolveCvPath(payload.cv_path || payload.cv_url, candidateId);
  const buffer = await storageService.downloadCv(cvPath);
  const { text: cvText } = await extractText(buffer);

  // CV yang tidak terbaca (mis. PDF hasil scan) ditolak SEKARANG, sebelum lamaran dibuat, supaya kandidat langsung diberi tahu.
  if (normalizeCvText(cvText).text.length < 100) {
    throw new ValidationError("Teks CV tidak terbaca atau terlalu pendek (mungkin PDF hasil scan/gambar).");
  }

  const { data: application, error: appError } = await applicationRepository.insert(
    { job_id, candidate_id: candidateId, cv_url: cvPath, status: "applied" },
    { consentAt: new Date().toISOString() },
  );
  if (appError) {
    if (appError.code === "23505") throw new ConflictError("Kamu sudah melamar ke posisi ini");
    throw appError;
  }

  await recordHistory(application.id, null, "applied", candidateId);

  // Lamaran SUDAH tersimpan sebelum analisis AI (lambat) dimulai, dan masuk antrean lebih dulu. Jadi bila fungsi serverless
  // dihentikan platform di tengah analisis (batas durasi) atau semua provider AI gagal, lamaran tidak hilang dan
  // worker /api/cron/analysis menyelesaikan analisisnya nanti.
  const queue = require("./analysisQueueService");
  await queue.enqueue(application.id, "menunggu analisis", 3 * 60 * 1000).catch(() => {});

  let analysis = null;
  try {
    analysis = await analyzeCv({ text: cvText, job, semantic: true });
  } catch (err) {
    logger.error({ err, jobId: job_id }, "Analisis CV gagal saat apply; lamaran tetap disimpan dan diantrekan");
  }

  if (analysis) {
    const { error: analysisError } = await applicationRepository.insertResumeAnalysis(application.id, analysis);
    if (analysisError) logger.error({ err: analysisError }, "Gagal simpan resume analysis");
    else await queue.markDone(application.id).catch(() => {});
  }

  const candidateDetail = await userRepository.findById(candidateId);
  const candidateName = candidateDetail?.full_name || candidateDetail?.email || "Kandidat";
  const jobTitle = job.title;
  const companyName = job.companies?.name || "perusahaan";
  const hrId = job.companies?.hr_id;
  const companyId = job.companies?.id;

  await createNotification(
    candidateId,
    "general",
    "Application submitted ✅",
    `Your application for ${jobTitle} at ${companyName} was submitted. Keep an eye on its status!`,
    { application_id: application.id, job_title: jobTitle, company_name: companyName },
  );

  if (hrId || companyId) {
    await notifyCompanyHr(
      companyId,
      hrId,
      "general",
      "New application 📄",
      `${candidateName} just applied for ${jobTitle}.`,
      { application_id: application.id, job_title: jobTitle },
    );
    if (analysis?.aiMeta?.injectionFlagged) {
      await notifyCompanyHr(
        companyId,
        hrId,
        "general",
        "CV needs a manual review ⚠️",
        `${candidateName}'s CV for ${jobTitle} contains unusual patterns (for example sentences aimed at AI tools). AI scores are only suggestions — review the CV manually.`,
        { application_id: application.id, job_title: jobTitle },
      );
    }
  }

  return { ...application, analysis_status: analysis ? "done" : "pending" };
}

// ── REANALYZE (HR pemilik / kandidat pemilik) ─────────────────
async function assertCanAccessApplication(user, app) {
  if (user.role === "candidate") {
    if (app.candidate_id !== user.id) throw new ForbiddenError();
  } else if (user.role === "hr") {
    const company = await companyRepository.findByHrId(user.id);
    if (!company || app.jobs?.company_id !== company.id) throw new ForbiddenError();
  } else {
    throw new ForbiddenError();
  }
}

async function reanalyzeApplication(user, applicationId) {
  const { data: app, error } = await applicationRepository.findForCv(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  await assertCanAccessApplication(user, app);
  if (!app.cv_url) throw new NotFoundError("CV tidak tersedia");

  const path = storageService.pathFromUrl(app.cv_url) || app.cv_url;
  const buffer = await storageService.downloadCv(path);
  const { text } = await extractText(buffer);
  const analysis = await analyzeCv({ text, job: app.jobs, semantic: true });

  const { error: saveError } = await applicationRepository.insertResumeAnalysis(app.id, analysis);
  if (saveError) throw saveError;
  return {
    resume_score: analysis.resumeScore,
    ats_score: analysis.atsScore,
    overall_score: analysis.overallScore,
    matching_score: analysis.matchingScore,
    injection_flagged: analysis.aiMeta.injectionFlagged,
  };
}

// Dipakai worker antrean (tanpa konteks user). Mengembalikan ringkasan skor.
async function reanalyzeSystem(applicationId) {
  const { data: app, error } = await applicationRepository.findForCv(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  if (!app.cv_url) throw new NotFoundError("CV tidak tersedia");
  const path = storageService.pathFromUrl(app.cv_url) || app.cv_url;
  const buffer = await storageService.downloadCv(path);
  const { text } = await extractText(buffer);
  const analysis = await analyzeCv({ text, job: app.jobs, semantic: true });
  const { error: saveError } = await applicationRepository.insertResumeAnalysis(app.id, analysis);
  if (saveError) throw saveError;
  return { overall_score: analysis.overallScore };
}

// ── SIGNED URL CV ─────────────────────────────────────────────
async function getCvUrl(user, applicationId) {
  const { data: app, error } = await applicationRepository.findForCv(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  await assertCanAccessApplication(user, app);
  if (!app.cv_url) throw new NotFoundError("CV tidak tersedia");
  const expiresIn = 300;
  return { url: await storageService.signedUrlForStored(app.cv_url, expiresIn), expires_in: expiresIn };
}

// ── RIWAYAT STATUS ────────────────────────────────────────────
async function getStatusHistory(user, applicationId) {
  const { data: app, error } = await applicationRepository.findForCv(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  await assertCanAccessApplication(user, app);
  const { data, error: histErr } = await applicationRepository.findStatusHistory(applicationId);
  if (histErr) {
    if (applicationRepository.isMissingTable(histErr)) return [];
    throw histErr;
  }
  return data || [];
}

// ── MINTA TINJAUAN MANUSIA (kandidat yang ditolak) ────────────
// Hak keberatan atas keputusan yang dibantu/berbasis otomatis (UU PDP/PP 33/2026). Dicatat di riwayat
// status (audit) dan HR pemilik lowongan diberi notifikasi. Satu permintaan aktif per lamaran.
const REVIEW_REASON_PREFIX = "Human review requested";

async function requestHumanReview(candidateId, applicationId, message) {
  const { data: app, error } = await applicationRepository.findForCv(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  if (app.candidate_id !== candidateId) throw new ForbiddenError();

  const { data: current } = await applicationRepository.findForStatusChange(applicationId);
  if (current?.status !== "rejected") {
    throw new ConflictError("Tinjauan manual hanya dapat diminta untuk lamaran yang ditolak.");
  }

  const { data: history } = await applicationRepository.findStatusHistory(applicationId);
  if ((history || []).some((h) => String(h.reason || "").startsWith(REVIEW_REASON_PREFIX))) {
    throw new ConflictError("Permintaan tinjauan manual sudah dikirim untuk lamaran ini.");
  }

  const note = String(message || "").trim().slice(0, 1000);
  await recordHistory(applicationId, "rejected", "rejected", candidateId, `${REVIEW_REASON_PREFIX}${note ? `: ${note}` : ""}`);

  const hrId = await companyRepository.findHrIdByCompanyId(app.jobs?.company_id);
  const jobTitle = app.jobs?.title || "this position";
  if (hrId || app.jobs?.company_id) {
    const candidate = await userRepository.findById(candidateId);
    await notifyCompanyHr(
      app.jobs?.company_id,
      hrId,
      "general",
      "Human review requested 🔎",
      `${candidate?.full_name || candidate?.email || "A candidate"} asked for a human review of the rejected application for ${jobTitle}.${note ? ` Message: ${note}` : ""}`,
      { application_id: applicationId, job_title: jobTitle },
    );
  }
  return { ok: true };
}

// ── DETAIL ANALISIS (HR pemilik / kandidat pemilik) ───────────
async function getAnalysis(user, applicationId) {
  const { data: app, error } = await applicationRepository.findForCv(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  await assertCanAccessApplication(user, app);
  const { data } = await applicationRepository.findResumeAnalysis(applicationId);
  if (!data) throw new NotFoundError("Analisis belum tersedia");
  const { embedding, ...rest } = data; // vektor 768 dimensi: besar dan tidak berguna bagi client
  return rest;
}

// ── GET MY APPLICATIONS (candidate) ──────────────────────────
async function getMyApplications(candidateId) {
  const { data, error } = await applicationRepository.findByCandidateId(candidateId);
  if (error) throw error;

  return data.map((a) => ({
    id: a.id,
    job_id: a.job_id,
    status: a.status,
    created_at: a.created_at,
    cv_url: a.cv_url || null,
    job_title: a.jobs?.title || "—",
    company_name: a.jobs?.companies?.name || "—",
    resume_score: a.resume_analysis?.resume_score ?? 0,
    matching_score: a.resume_analysis?.matching_score ?? 0,
  }));
}

// ── CHECK APPLIED ─────────────────────────────────────────────
async function checkApplied(candidateId, jobId) {
  const data = await applicationRepository.findByJobAndCandidate(jobId, candidateId);
  return { applied: !!data, status: data?.status || null };
}

// ── CREATE OFFER TOKEN ─────────────────────────────────────────
async function createOfferToken(hrId, applicationId, expiresAt) {
  if (!expiresAt) throw new ValidationError("expires_at wajib diisi");
  const exp = new Date(expiresAt);
  if (Number.isNaN(exp.getTime())) throw new ValidationError("expires_at tidak valid");
  const now = Date.now();
  if (exp.getTime() <= now) throw new ValidationError("expires_at harus di masa depan");
  if (exp.getTime() > now + 120 * 24 * 3600 * 1000) throw new ValidationError("Masa berlaku offer maksimal 120 hari");

  const company = await companyRepository.findByHrId(hrId);
  if (!company) throw new ForbiddenError();
  const { data: app, error } = await applicationRepository.findForStatusChange(applicationId);
  if (error || !app) throw new NotFoundError("Lamaran tidak ditemukan");
  if (app.jobs?.company_id !== company.id) throw new ForbiddenError();

  // Offer hanya untuk kandidat yang sudah dievaluasi (atau mengirim ulang offer yang masih berjalan).
  if (!["evaluated", "offered"].includes(app.status)) {
    throw new ConflictError("Offer hanya bisa dibuat untuk kandidat yang sudah dievaluasi.");
  }
  if (app.offer_status === "accepted") throw new ConflictError("Offer sudah diterima kandidat.");

  const { error: updErr } = await applicationRepository.updateOfferPending(applicationId, expiresAt);
  if (updErr) throw updErr;

  return sign(applicationId, expiresAt); // bisa throw -- diteruskan ke caller
}

// ── UPDATE OFFER STATUS (accept/decline) ────────────────────────
async function updateOfferStatus(offerAuthVia, userId, applicationId, offerStatus) {
  const VALID_OFFER_STATUSES = ["accepted", "declined"];
  if (!VALID_OFFER_STATUSES.includes(offerStatus)) {
    throw new ValidationError("offer_status tidak valid");
  }

  const { data: app, error: appError } = await applicationRepository.findOfferDetail(applicationId);
  if (appError || !app) throw new NotFoundError("Lamaran tidak ditemukan");

  if (offerAuthVia === "session" && userId !== app.candidate_id) {
    throw new ForbiddenError();
  }

  if (!["evaluated", "offered"].includes(app.status)) {
    throw new ConflictError("Offer ini sudah tidak berlaku.");
  }

  if (app.offer_expires_at && new Date(app.offer_expires_at) < new Date()) {
    throw new AppError("Offer sudah kedaluwarsa", 410);
  }

  if (app.offer_status && app.offer_status !== "pending") {
    throw new ConflictError(`Offer sudah pernah direspons sebelumnya (${app.offer_status})`);
  }

  const updateData = { offer_status: offerStatus };
  if (offerStatus === "accepted") updateData.status = "hired";

  // Atomik: hanya berhasil kalau offer MASIH pending -> dua klik/dua tab bersamaan tidak bisa lolos keduanya.
  const { data, error } = await applicationRepository.updateOfferStatusIfPending(applicationId, updateData);
  if (error) throw error;
  if (!data) throw new ConflictError("Offer sudah direspons sebelumnya.");

  if (offerStatus === "accepted") {
    await recordHistory(applicationId, app.status, "hired", offerAuthVia === "session" ? userId : null, "offer accepted");
  }

  const jobTitle = app.jobs?.title || "this position";
  const isAccepted = offerStatus === "accepted";

  // Sync notifikasi offer_letter lama supaya OfferNotifCard di dashboard
  // ikut mencerminkan accepted/declined -- non-critical, jangan gagalkan
  // seluruh request kalau ini error.
  try {
    const supabase = require("../config/supabase");
    const { data: existingNotif } = await supabase
      .from("notifications")
      .select("id, metadata")
      .eq("application_id", applicationId)
      .eq("type", "offer_letter")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingNotif) {
      await supabase
        .from("notifications")
        .update({
          title: isAccepted ? `Offer Diterima — ${jobTitle}` : `Offer Ditolak — ${jobTitle}`,
          message: isAccepted
            ? `Kamu telah menerima offer untuk posisi ${jobTitle}.`
            : `You declined the offer for ${jobTitle}.`,
          metadata: { ...(existingNotif.metadata || {}), offer_status: offerStatus },
          read: false,
        })
        .eq("id", existingNotif.id);
    }
  } catch (notifSyncErr) {
    logger.error({ err: notifSyncErr }, "[updateOfferStatus] Gagal sync notification metadata");
  }

  const hrId = app.jobs?.companies?.hr_id;

  if (hrId) {
    await createNotification(
      hrId,
      "status_update",
      isAccepted ? "Offer accepted 🎉" : "Offer declined",
      `The candidate ${isAccepted ? "accepted" : "declined"} the offer for ${jobTitle}.`,
      { application_id: applicationId, job_title: jobTitle, offer_status: offerStatus },
    );
  }

  await createNotification(
    app.candidate_id,
    "status_update",
    isAccepted ? "Congratulations, you are hired! 🎉" : "Offer declined",
    isAccepted
      ? `Congratulations! You are officially hired for ${jobTitle}. We look forward to having you on the team.`
      : `You declined the offer for ${jobTitle}.`,
    { application_id: applicationId, job_title: jobTitle, offer_status: offerStatus },
  );

  const candidateDetail = await userRepository.findById(app.candidate_id);

  return {
    ...data,
    candidate_name: candidateDetail?.full_name || candidateDetail?.email || null,
    candidate_email: candidateDetail?.email || null,
    job_title: jobTitle,
    company_name: app.jobs?.companies?.name || null,
  };
}

// ── UPDATE ONBOARDING SENT FLAG ──────────────────────────────
async function updateOnboardingSent(hrId, applicationId, onboardingSent) {
  if (typeof onboardingSent !== "boolean") {
    throw new ValidationError("onboarding_sent harus boolean");
  }

  await assertApplicationOwnedByHR(hrId, applicationId);

  const { data, error } = await applicationRepository.updateOnboardingSent(applicationId, onboardingSent);
  if (error) throw error;

  if (onboardingSent) {
    const jobTitle = data.jobs?.title || "this position";

    await createNotification(
      hrId,
      "status_update",
      "Onboarding email sent 📋",
      `The onboarding details for ${jobTitle} were sent to the candidate.`,
      { application_id: applicationId, job_title: jobTitle },
    );

    await createNotification(
      data.candidate_id,
      "status_update",
      "Welcome aboard! 🎊",
      `Welcome! The onboarding details for ${jobTitle} were emailed to you — check your email to see what to prepare before your first day.`,
      { application_id: applicationId, job_title: jobTitle },
    );
  }

  return data;
}

module.exports = {
  getHRApplications,
  updateApplicationStatus,
  applyJob,
  reanalyzeApplication,
  reanalyzeSystem,
  assertApplicationOwnedByHR,
  requestHumanReview,
  getCvUrl,
  getStatusHistory,
  getAnalysis,
  isPastDeadline,
  getMyApplications,
  checkApplied,
  createOfferToken,
  updateOfferStatus,
  updateOnboardingSent,
};
