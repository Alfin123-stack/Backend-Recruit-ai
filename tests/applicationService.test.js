jest.mock("../repositories/applicationRepository");
jest.mock("../repositories/jobRepository");
jest.mock("../repositories/companyRepository");
jest.mock("../repositories/userRepository");
jest.mock("../controllers/notificationController", () => ({ createNotification: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../services/storageService");
jest.mock("../utils/pdfExtractor");
jest.mock("../services/analysisService");
jest.mock("../services/analysisQueueService");

const appRepo = require("../repositories/applicationRepository");
const jobRepo = require("../repositories/jobRepository");
const companyRepo = require("../repositories/companyRepository");
const userRepo = require("../repositories/userRepository");
const storage = require("../services/storageService");
const { extractText } = require("../utils/pdfExtractor");
const { analyzeCv } = require("../services/analysisService");
const queue = require("../services/analysisQueueService");
const { createNotification } = require("../controllers/notificationController");
const svc = require("../services/applicationService");

const JOB = { id: "j1", title: "Backend", is_active: true, deadline: null, skills: ["Node.js"], companies: { id: "c1", name: "Acme", hr_id: "hr1" } };

beforeEach(() => {
  jest.resetAllMocks();
  createNotification.mockResolvedValue(undefined);
  appRepo.isMissingTable.mockReturnValue(false);
  appRepo.insertStatusHistory.mockResolvedValue({ error: null });
  userRepo.findById.mockResolvedValue({ full_name: "Budi", email: "b@x.com" });
  queue.enqueue.mockResolvedValue(undefined);
  queue.markDone.mockResolvedValue(undefined);
});

describe("applyJob", () => {
  const ok = () => {
    jobRepo.findForApply.mockResolvedValue(JOB);
    appRepo.findByJobAndCandidate.mockResolvedValue(null);
    storage.resolveCvPath.mockReturnValue("u1/cv.pdf");
    storage.downloadCv.mockResolvedValue(Buffer.from("%PDF-"));
    extractText.mockResolvedValue({ text: "cv text ".repeat(50), pages: 1 });
    analyzeCv.mockResolvedValue({ resumeScore: 70, matchingScore: 66, aiMeta: { injectionFlagged: false } });
    appRepo.insert.mockResolvedValue({ data: { id: "a1", status: "applied" }, error: null });
    appRepo.insertResumeAnalysis.mockResolvedValue({ error: null });
  };

  test("skor dari client DIABAIKAN: yang disimpan hasil analisis server", async () => {
    ok();
    const res = await svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true, analysis: { matchingScore: 100, resumeScore: 100 } });
    expect(analyzeCv).toHaveBeenCalledWith({ text: expect.any(String), job: JOB, semantic: true });
    expect(appRepo.insertResumeAnalysis).toHaveBeenCalledWith("a1", expect.objectContaining({ matchingScore: 66, resumeScore: 70 }));
    expect(res.analysis_status).toBe("done");
  });

  test("tanpa persetujuan -> 400", async () => {
    ok();
    await expect(svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf" })).rejects.toMatchObject({ statusCode: 400 });
  });

  test("lowongan nonaktif / tidak ada -> 404", async () => {
    ok();
    jobRepo.findForApply.mockResolvedValue({ ...JOB, is_active: false });
    await expect(svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true })).rejects.toMatchObject({ statusCode: 404 });
  });

  test("lewat deadline -> 410", async () => {
    ok();
    jobRepo.findForApply.mockResolvedValue({ ...JOB, deadline: "2020-01-01" });
    await expect(svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true })).rejects.toMatchObject({ statusCode: 410 });
  });

  test("sudah melamar -> 409; unique violation DB -> 409", async () => {
    ok();
    appRepo.findByJobAndCandidate.mockResolvedValue({ id: "x" });
    await expect(svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true })).rejects.toMatchObject({ statusCode: 409 });
    ok();
    appRepo.insert.mockResolvedValue({ data: null, error: { code: "23505" } });
    await expect(svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true })).rejects.toMatchObject({ statusCode: 409 });
  });

  test("lamaran DISIMPAN dan diantrekan SEBELUM analisis AI berjalan (aman bila fungsi dihentikan platform)", async () => {
    ok();
    const order = [];
    appRepo.insert.mockImplementation(async () => (order.push("insert"), { data: { id: "a1", status: "applied" }, error: null }));
    queue.enqueue.mockImplementation(async () => { order.push("enqueue"); });
    analyzeCv.mockImplementation(async () => (order.push("analyze"), { resumeScore: 70, matchingScore: 66, aiMeta: {} }));
    queue.markDone.mockImplementation(async () => { order.push("markDone"); });
    await svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true });
    expect(order).toEqual(["insert", "enqueue", "analyze", "markDone"]);
  });

  test("analisis gagal -> antrean TIDAK ditandai selesai (worker akan mencoba lagi)", async () => {
    ok();
    analyzeCv.mockRejectedValue(new Error("AI down"));
    const r = await svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true });
    expect(r.analysis_status).toBe("pending");
    expect(queue.enqueue).toHaveBeenCalledWith("a1", expect.any(String), 180000);
    expect(queue.markDone).not.toHaveBeenCalled();
  });

  test("PDF hasil scan (teks terlalu pendek) ditolak SEBELUM lamaran dibuat", async () => {
    ok();
    extractText.mockResolvedValue({ text: "scan", pages: 1 });
    await expect(svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(appRepo.insert).not.toHaveBeenCalled();
    expect(analyzeCv).not.toHaveBeenCalled();
  });

  test("AI down -> lamaran tetap tersimpan (analysis_status=pending)", async () => {
    ok();
    analyzeCv.mockRejectedValue(Object.assign(new Error("down"), { statusCode: 503 }));
    const res = await svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true });
    expect(res.analysis_status).toBe("pending");
    expect(appRepo.insertResumeAnalysis).not.toHaveBeenCalled();
  });

  test("CV terdeteksi injeksi -> HR diberi notifikasi tinjau manual", async () => {
    ok();
    analyzeCv.mockResolvedValue({ resumeScore: 99, matchingScore: 99, aiMeta: { injectionFlagged: true } });
    await svc.applyJob("u1", { job_id: "j1", cv_path: "u1/cv.pdf", consent: true });
    expect(createNotification).toHaveBeenCalledWith("hr1", "general", expect.stringMatching(/manual review/i), expect.any(String), expect.any(Object));
  });
});

describe("updateApplicationStatus", () => {
  const cur = (o = {}) => ({ id: "a1", status: "applied", offer_status: null, candidate_id: "u1", jobs: { company_id: "c1", title: "Backend" }, ...o });
  beforeEach(() => {
    companyRepo.findByHrId.mockResolvedValue({ id: "c1" });
    appRepo.findForStatusChange.mockResolvedValue({ data: cur(), error: null });
    appRepo.updateStatusIf.mockResolvedValue({ data: { id: "a1", status: "shortlisted", candidate_id: "u1", jobs: { title: "Backend" } }, error: null });
  });

  test("HR company lain -> 403 (IDOR)", async () => {
    companyRepo.findByHrId.mockResolvedValue({ id: "OTHER" });
    await expect(svc.updateApplicationStatus("hr2", "a1", { status: "shortlisted" })).rejects.toMatchObject({ statusCode: 403 });
    expect(appRepo.updateStatusIf).not.toHaveBeenCalled();
  });

  test("transisi tidak valid -> 409 dan tidak menulis", async () => {
    await expect(svc.updateApplicationStatus("hr1", "a1", { status: "hired" })).rejects.toMatchObject({ statusCode: 409 });
    expect(appRepo.updateStatusIf).not.toHaveBeenCalled();
  });

  test("sukses: update bersyarat + riwayat + notifikasi", async () => {
    await svc.updateApplicationStatus("hr1", "a1", { status: "shortlisted" });
    expect(appRepo.updateStatusIf).toHaveBeenCalledWith("a1", "applied", "shortlisted", {});
    expect(appRepo.insertStatusHistory).toHaveBeenCalledWith(expect.objectContaining({ from_status: "applied", to_status: "shortlisted", changed_by: "hr1" }));
    expect(createNotification).toHaveBeenCalledWith("u1", "status_update", expect.any(String), expect.any(String), expect.any(Object));
  });

  test("balapan: 0 baris terupdate -> 409", async () => {
    appRepo.updateStatusIf.mockResolvedValue({ data: null, error: null });
    await expect(svc.updateApplicationStatus("hr1", "a1", { status: "shortlisted" })).rejects.toMatchObject({ statusCode: 409 });
  });

  test("status sama = no-op tanpa notifikasi dobel", async () => {
    appRepo.findForStatusChange.mockResolvedValue({ data: cur({ status: "shortlisted" }), error: null });
    await svc.updateApplicationStatus("hr1", "a1", { status: "shortlisted" });
    expect(appRepo.updateStatusIf).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });

  test("menarik offer yang belum diterima membersihkan offer_status (link email lama mati)", async () => {
    appRepo.findForStatusChange.mockResolvedValue({ data: cur({ status: "offered", offer_status: "pending" }), error: null });
    appRepo.updateStatusIf.mockResolvedValue({ data: { id: "a1", status: "rejected", candidate_id: "u1", jobs: { title: "B" } }, error: null });
    await svc.updateApplicationStatus("hr1", "a1", { status: "rejected", skipStatusNotification: true });
    expect(appRepo.updateStatusIf).toHaveBeenCalledWith("a1", "offered", "rejected", { offer_status: null });
  });
});

describe("offer", () => {
  const future = () => new Date(Date.now() + 7 * 864e5).toISOString();

  test("offer-token: hanya untuk status evaluated/offered", async () => {
    companyRepo.findByHrId.mockResolvedValue({ id: "c1" });
    appRepo.findForStatusChange.mockResolvedValue({ data: { id: "a1", status: "applied", jobs: { company_id: "c1" } }, error: null });
    await expect(svc.createOfferToken("hr1", "a1", future())).rejects.toMatchObject({ statusCode: 409 });
  });

  test("offer-token: expires_at lampau / tak valid ditolak", async () => {
    await expect(svc.createOfferToken("hr1", "a1", "2020-01-01")).rejects.toMatchObject({ statusCode: 400 });
    await expect(svc.createOfferToken("hr1", "a1", "bukan-tanggal")).rejects.toMatchObject({ statusCode: 400 });
  });

  test("offer-token sukses untuk evaluated", async () => {
    companyRepo.findByHrId.mockResolvedValue({ id: "c1" });
    appRepo.findForStatusChange.mockResolvedValue({ data: { id: "a1", status: "evaluated", offer_status: null, jobs: { company_id: "c1" } }, error: null });
    appRepo.updateOfferPending.mockResolvedValue({ error: null });
    const token = await svc.createOfferToken("hr1", "a1", future());
    expect(typeof token).toBe("string");
  });

  const offerApp = (o = {}) => ({ id: "a1", status: "offered", offer_status: "pending", offer_expires_at: null, candidate_id: "u1", jobs: { title: "B", companies: { hr_id: "hr1" } }, ...o });

  test("accept atomik: respons ganda -> 409", async () => {
    appRepo.findOfferDetail.mockResolvedValue({ data: offerApp(), error: null });
    appRepo.updateOfferStatusIfPending.mockResolvedValue({ data: null, error: null }); // sudah diambil request lain
    await expect(svc.updateOfferStatus("session", "u1", "a1", "accepted")).rejects.toMatchObject({ statusCode: 409 });
  });

  test("offer tidak berlaku setelah lamaran ditolak -> 409", async () => {
    appRepo.findOfferDetail.mockResolvedValue({ data: offerApp({ status: "rejected" }), error: null });
    await expect(svc.updateOfferStatus("token", null, "a1", "accepted")).rejects.toMatchObject({ statusCode: 409 });
    expect(appRepo.updateOfferStatusIfPending).not.toHaveBeenCalled();
  });

  test("kandidat lain via session -> 403", async () => {
    appRepo.findOfferDetail.mockResolvedValue({ data: offerApp(), error: null });
    await expect(svc.updateOfferStatus("session", "intruder", "a1", "accepted")).rejects.toMatchObject({ statusCode: 403 });
  });

  test("offer kedaluwarsa -> 410", async () => {
    appRepo.findOfferDetail.mockResolvedValue({ data: offerApp({ offer_expires_at: "2020-01-01T00:00:00Z" }), error: null });
    await expect(svc.updateOfferStatus("token", null, "a1", "accepted")).rejects.toMatchObject({ statusCode: 410 });
  });
});

describe("akses CV / riwayat / analisis", () => {
  const cvApp = { id: "a1", candidate_id: "u1", cv_url: "u1/cv.pdf", jobs: { company_id: "c1" } };
  beforeEach(() => appRepo.findForCv.mockResolvedValue({ data: cvApp, error: null }));

  test("kandidat pemilik boleh; kandidat lain 403", async () => {
    storage.signedUrlForStored.mockResolvedValue("https://signed");
    await expect(svc.getCvUrl({ id: "u1", role: "candidate" }, "a1")).resolves.toMatchObject({ url: "https://signed" });
    await expect(svc.getCvUrl({ id: "u2", role: "candidate" }, "a1")).rejects.toMatchObject({ statusCode: 403 });
  });

  test("HR company yang sama boleh; HR company lain 403", async () => {
    storage.signedUrlForStored.mockResolvedValue("https://signed");
    companyRepo.findByHrId.mockResolvedValueOnce({ id: "c1" });
    await expect(svc.getCvUrl({ id: "hr1", role: "hr" }, "a1")).resolves.toBeDefined();
    companyRepo.findByHrId.mockResolvedValueOnce({ id: "c2" });
    await expect(svc.getCvUrl({ id: "hr9", role: "hr" }, "a1")).rejects.toMatchObject({ statusCode: 403 });
  });

  test("riwayat: tabel belum dimigrasi -> []", async () => {
    appRepo.findStatusHistory.mockResolvedValue({ data: null, error: { code: "42P01" } });
    appRepo.isMissingTable.mockReturnValue(true);
    await expect(svc.getStatusHistory({ id: "u1", role: "candidate" }, "a1")).resolves.toEqual([]);
  });
});

test("isPastDeadline: tanggal murni berlaku sampai akhir hari WIB", () => {
  expect(svc.isPastDeadline("2026-12-01", new Date("2026-12-01T16:00:00Z"))).toBe(false); // 23:00 WIB
  expect(svc.isPastDeadline("2026-12-01", new Date("2026-12-01T17:30:00Z"))).toBe(true); // 00:30 WIB esok
  expect(svc.isPastDeadline(null)).toBe(false);
});

describe("requestHumanReview", () => {
  const base = { id: "a1", candidate_id: "u1", jobs: { company_id: "c1", title: "Backend" } };
  beforeEach(() => {
    appRepo.findForCv.mockResolvedValue({ data: base, error: null });
    appRepo.findForStatusChange.mockResolvedValue({ data: { status: "rejected" }, error: null });
    appRepo.findStatusHistory.mockResolvedValue({ data: [], error: null });
    companyRepo.findHrIdByCompanyId.mockResolvedValue("hr1");
  });

  test("kandidat pemilik: dicatat di riwayat + HR diberi notifikasi", async () => {
    await svc.requestHumanReview("u1", "a1", "Mohon ditinjau ulang");
    expect(appRepo.insertStatusHistory).toHaveBeenCalledWith(expect.objectContaining({ reason: expect.stringMatching(/^Human review requested: Mohon/) }));
    expect(createNotification).toHaveBeenCalledWith("hr1", "general", expect.any(String), expect.stringMatching(/Mohon ditinjau/), expect.any(Object));
  });
  test("bukan pemilik -> 403; belum ditolak -> 409; sudah pernah -> 409", async () => {
    await expect(svc.requestHumanReview("intruder", "a1")).rejects.toMatchObject({ statusCode: 403 });
    appRepo.findForStatusChange.mockResolvedValue({ data: { status: "review" }, error: null });
    await expect(svc.requestHumanReview("u1", "a1")).rejects.toMatchObject({ statusCode: 409 });
    appRepo.findForStatusChange.mockResolvedValue({ data: { status: "rejected" }, error: null });
    appRepo.findStatusHistory.mockResolvedValue({ data: [{ reason: "Human review requested: x" }], error: null });
    await expect(svc.requestHumanReview("u1", "a1")).rejects.toMatchObject({ statusCode: 409 });
  });
});
