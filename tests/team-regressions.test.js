// Regresi dari audit v3.2: anggota tim HR harus diperlakukan setara pemilik di semua jalur, dan beberapa bug validasi/kebocoran.
jest.mock("../repositories/applicationRepository");
jest.mock("../repositories/companyRepository");
jest.mock("../repositories/userRepository");
jest.mock("../repositories/jobRepository");
jest.mock("../repositories/interviewRepository");
jest.mock("../repositories/slotOfferRepository");
jest.mock("../repositories/evaluationRepository");
jest.mock("../controllers/notificationController", () => ({ createNotification: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../services/storageService");
jest.mock("../utils/pdfExtractor");
jest.mock("../services/analysisService");

const appRepo = require("../repositories/applicationRepository");
const companyRepo = require("../repositories/companyRepository");
const ivRepo = require("../repositories/interviewRepository");
const slotRepo = require("../repositories/slotOfferRepository");
const evalRepo = require("../repositories/evaluationRepository");
const { createNotification } = require("../controllers/notificationController");
const { notifyCompanyHr } = require("../services/hrNotify");
const evaluationService = require("../services/evaluationService");
const companyService = require("../services/companyService");
const slots = require("../services/slotOfferService");
const appService = require("../services/applicationService");
const { chatSchema, analyzeSchema } = require("../validators/aiValidator");
const { evaluationSchema, updateInterviewSchema } = require("../validators/interviewValidator");
const { updateStatusSchema } = require("../validators/applicationValidator");

beforeEach(() => {
  jest.resetAllMocks();
  createNotification.mockResolvedValue(undefined);
});

describe("notifikasi ke seluruh tim", () => {
  test("pemilik + anggota semua menerima; duplikat dibuang", async () => {
    companyRepo.listHrIds.mockResolvedValue(["owner", "m1", "m1"]);
    await notifyCompanyHr("c1", "owner", "general", "t", "m", {});
    expect(createNotification.mock.calls.map((c) => c[0]).sort()).toEqual(["m1", "owner"]);
  });
  test("daftar tim gagal dibaca -> fallback ke pemilik", async () => {
    companyRepo.listHrIds.mockRejectedValue(new Error("tabel belum ada"));
    await notifyCompanyHr("c1", "owner", "general", "t", "m", {});
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(createNotification.mock.calls[0][0]).toBe("owner");
  });
});

describe("anggota tim", () => {
  test("anggota boleh membaca evaluasi lamaran company-nya; HR company lain tidak", async () => {
    evalRepo.findApplicationForAccessCheck.mockResolvedValue({ data: { id: "a1", candidate_id: "u1", jobs: { company_id: "c1", companies: { hr_id: "owner" } } }, error: null });
    evalRepo.findByApplicationId.mockResolvedValue({ data: [{ id: "e1", score: 7, recommendation: "hire", notes: "ok", created_at: "x", users: { full_name: "HR" } }], error: null });
    companyRepo.findByHrId.mockResolvedValueOnce({ id: "c1" }); // anggota tim (bukan hr_id pemilik)
    await expect(evaluationService.getEvaluationsByApplication("member", "hr", "a1")).resolves.toHaveLength(1);
    companyRepo.findByHrId.mockResolvedValueOnce({ id: "OTHER" });
    await expect(evaluationService.getEvaluationsByApplication("hr-x", "hr", "a1")).rejects.toMatchObject({ statusCode: 403 });
  });

  test("anggota tidak boleh mengubah profil company", async () => {
    companyRepo.findOwnedByHrId.mockResolvedValue(null);
    await expect(companyService.updateCompany("member", { name: "X" })).rejects.toMatchObject({ statusCode: 403 });
    expect(companyRepo.updateByHrId).not.toHaveBeenCalled();
  });
});

describe("slot pick memakai logika upsert interview", () => {
  const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  const offer = (slotsArr) => ({ id: "o1", application_id: "a1", status: "open", slots: slotsArr, type: "online", location: null, notes: null, duration_minutes: 60, applications: { candidate_id: "u1", status: "interview", jobs: { title: "B", company_id: "c1", companies: { hr_id: "hr1" } } } });

  test("sudah ada interview (mis. dibatalkan) -> diperbarui, bukan baris kedua", async () => {
    const s = [soon(24)];
    slotRepo.findById.mockResolvedValue({ data: offer(s), error: null });
    slotRepo.transitionIfOpen.mockResolvedValue({ data: { id: "o1" }, error: null });
    slotRepo.update.mockResolvedValue({ error: null });
    ivRepo.findLatestByApplicationId.mockResolvedValue({ id: "iv-old" });
    ivRepo.updateInterviewById.mockResolvedValue({ data: { id: "iv-old" }, error: null });
    companyRepo.listHrIds.mockResolvedValue(["hr1"]);
    const r = await slots.pick("u1", "o1", s[0]);
    expect(r.interview_id).toBe("iv-old");
    expect(ivRepo.insertInterview).not.toHaveBeenCalled();
    expect(ivRepo.updateInterviewById).toHaveBeenCalledWith("iv-old", expect.objectContaining({ status: "scheduled" }));
  });
});

describe("validator", () => {
  test("riwayat chat dengan balasan asisten panjang tidak ditolak (dipotong)", () => {
    const long = "x".repeat(6000);
    const r = chatSchema.safeParse({ message: "halo", conversationHistory: [{ role: "assistant", content: long }, { role: "user", content: "ok" }] });
    expect(r.success).toBe(true);
    expect(r.data.conversationHistory[0].content).toHaveLength(3000);
  });
  test("pesan baru tetap dibatasi 2000", () => {
    expect(chatSchema.safeParse({ message: "x".repeat(2001) }).success).toBe(false);
  });
  test("catatan rich-text panjang diterima (evaluasi, interview, status)", () => {
    const html = `<p>${"catatan ".repeat(1500)}</p>`; // ~12 ribu karakter
    expect(evaluationSchema.safeParse({ application_id: "5b2c4a1e-1111-4111-8111-111111111111", score: 8, recommendation: "hire", notes: html }).success).toBe(true);
    expect(updateInterviewSchema.safeParse({ notes: html }).success).toBe(true);
    expect(updateStatusSchema.safeParse({ status: "offered", notes: html }).success).toBe(true);
  });
  test("payload nyata dari frontend lolos (reschedule, status offer)", () => {
    expect(updateInterviewSchema.safeParse({ status: "scheduled", scheduled_at: "2026-12-10T03:00:00.000Z", type: "online", location: null, notes: null }).success).toBe(true);
    expect(analyzeSchema.safeParse({ text: "x".repeat(200) }).success).toBe(true);
  });
});

test("detail analisis tidak membocorkan vektor embedding", async () => {
  appRepo.findForCv.mockResolvedValue({ data: { id: "a1", candidate_id: "u1", jobs: { company_id: "c1" } }, error: null });
  appRepo.findResumeAnalysis.mockResolvedValue({ data: { id: "r1", resume_score: 70, embedding: "[0.1,0.2]" }, error: null });
  const out = await appService.getAnalysis({ id: "u1", role: "candidate" }, "a1");
  expect(out.resume_score).toBe(70);
  expect("embedding" in out).toBe(false);
});
