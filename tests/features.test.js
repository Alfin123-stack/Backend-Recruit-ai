jest.mock("../repositories/applicationRepository");
jest.mock("../repositories/companyRepository");
jest.mock("../repositories/userRepository");
jest.mock("../repositories/jobRepository");
jest.mock("../repositories/interviewRepository");
jest.mock("../repositories/slotOfferRepository");
jest.mock("../repositories/emailTemplateRepository");
jest.mock("../controllers/notificationController", () => ({ createNotification: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../services/embeddingService", () => ({ enabled: jest.fn(() => false), embedQuery: jest.fn(), embedDocument: jest.fn(), cosine: jest.fn(), similarityToScore: jest.fn((c) => Math.round(c * 100)), toPgVector: jest.fn(() => "[0]") }));
jest.mock("../services/storageService");
jest.mock("../utils/pdfExtractor");
jest.mock("../services/analysisService");

const appRepo = require("../repositories/applicationRepository");
const companyRepo = require("../repositories/companyRepository");
const userRepo = require("../repositories/userRepository");
const ivRepo = require("../repositories/interviewRepository");
const slotRepo = require("../repositories/slotOfferRepository");
const tplRepo = require("../repositories/emailTemplateRepository");
const embeddings = require("../services/embeddingService");
const { createNotification } = require("../controllers/notificationController");
const talent = require("../services/talentService");
const slots = require("../services/slotOfferService");
const templates = require("../services/emailTemplateService");

beforeEach(() => {
  jest.resetAllMocks();
  createNotification.mockResolvedValue(undefined);
  embeddings.enabled.mockReturnValue(false);
  embeddings.similarityToScore.mockImplementation((c) => Math.round(c * 100));
  embeddings.toPgVector.mockReturnValue("[0]");
  appRepo.isMissingColumn.mockImplementation((e) => e?.code === "42703");
  appRepo.isMissingTable.mockImplementation((e) => e?.code === "42P01");
  companyRepo.findByHrId.mockResolvedValue({ id: "c1" });
  appRepo.findWithJobCompany.mockResolvedValue({ data: { id: "a1", jobs: { company_id: "c1" } }, error: null });
});

const row = (id, name, skills, extra = {}) => ({ id, status: "applied", created_at: "2026-01-01", candidate_id: `u-${id}`, jobs: { id: "j", title: "Backend", companies: { name: "Acme" } }, resume_analysis: { resume_score: 70, matching_score: 60, extracted_skills: skills.map((n) => ({ name: n, level: 70 })) }, ...extra });

describe("talent pool", () => {
  beforeEach(() => {
    appRepo.findByCompanyId.mockResolvedValue({ count: 3, error: null, data: [row("a1", "x", ["Python", "SQL"], { tags: ["silver"] }), row("a2", "x", ["Node.js", "Docker"]), row("a3", "x", ["Figma"])] });
    userRepo.findByIds.mockResolvedValue([{ id: "u-a1", full_name: "Ani" }, { id: "u-a2", full_name: "Budi" }, { id: "u-a3", full_name: "Cici" }]);
  });

  test("mode keyword: urut by relevansi, yang tidak cocok dibuang", async () => {
    const r = await talent.searchTalentPool("hr1", { q: "python sql" });
    expect(r.mode).toBe("keyword");
    expect(r.items.map((i) => i.id)).toEqual(["a1"]);
    expect(r.items[0].relevance).toBeGreaterThan(50);
  });

  test("filter tag", async () => {
    const r = await talent.searchTalentPool("hr1", { tag: "silver" });
    expect(r.items.map((i) => i.id)).toEqual(["a1"]);
    expect(r.mode).toBe("browse");
  });

  test("mode semantik memakai RPC dan menggabungkan dengan keyword", async () => {
    embeddings.embedQuery.mockResolvedValue([1]);
    appRepo.rpcMatchApplications.mockResolvedValue({ data: [{ application_id: "a2", similarity: 0.9 }, { application_id: "a3", similarity: 0.2 }], error: null });
    const r = await talent.searchTalentPool("hr1", { q: "backend engineer" });
    expect(r.mode).toBe("semantic+keyword");
    expect(r.items[0].id).toBe("a2");
    expect(appRepo.rpcMatchApplications).toHaveBeenCalledWith("[0]", "c1", 200);
  });

  test("RPC error -> jatuh ke keyword, tidak melempar", async () => {
    embeddings.embedQuery.mockResolvedValue([1]);
    appRepo.rpcMatchApplications.mockResolvedValue({ data: null, error: { message: "fn missing" } });
    const r = await talent.searchTalentPool("hr1", { q: "docker" });
    expect(r.mode).toBe("keyword");
    expect(r.items.map((i) => i.id)).toEqual(["a2"]);
  });
});

describe("catatan, tag, aksi massal", () => {
  test("tag dinormalisasi; kolom belum ada -> 501", async () => {
    appRepo.updateTags.mockResolvedValue({ data: { id: "a1", tags: ["vip", "backend"] }, error: null });
    const r = await talent.setTags("hr1", "a1", [" VIP ", "vip", "Backend"]);
    expect(appRepo.updateTags).toHaveBeenCalledWith("a1", ["vip", "backend"]);
    expect(r.tags).toEqual(["vip", "backend"]);
    appRepo.updateTags.mockResolvedValue({ data: null, error: { code: "42703" } });
    await expect(talent.setTags("hr1", "a1", ["x"])).rejects.toMatchObject({ statusCode: 501 });
  });

  test("HR company lain tidak bisa menambah catatan", async () => {
    companyRepo.findByHrId.mockResolvedValue({ id: "OTHER" });
    await expect(talent.addNote("hr9", "a1", "rahasia")).rejects.toMatchObject({ statusCode: 403 });
    expect(appRepo.insertNote).not.toHaveBeenCalled();
  });

  test("hapus catatan hanya milik penulis", async () => {
    appRepo.deleteNote.mockResolvedValue({ data: null, error: null });
    await expect(talent.deleteNote("hr1", "a1", "n1")).rejects.toMatchObject({ statusCode: 404 });
    expect(appRepo.deleteNote).toHaveBeenCalledWith("n1", "a1", "hr1");
  });

  test("bulk: hasil per item (sebagian gagal karena transisi/IDOR) tanpa menghentikan sisanya", async () => {
    appRepo.findForStatusChange.mockImplementation(async (id) => ({
      data: id === "ok" ? { id, status: "applied", candidate_id: "u1", jobs: { company_id: "c1", title: "B" } } : { id, status: "hired", offer_status: "accepted", candidate_id: "u2", jobs: { company_id: "c1", title: "B" } },
      error: null,
    }));
    appRepo.updateStatusIf.mockResolvedValue({ data: { id: "ok", status: "shortlisted", candidate_id: "u1", jobs: { title: "B" } }, error: null });
    appRepo.insertStatusHistory.mockResolvedValue({ error: null });
    const r = await talent.bulkUpdateStatus("hr1", ["ok", "done"], "shortlisted", true);
    expect(r.succeeded).toBe(1);
    expect(r.failed).toBe(1);
    expect(r.results.find((x) => x.id === "done")).toMatchObject({ ok: false, code: 409 });
  });
});

describe("self-scheduling", () => {
  const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString();

  test("normalizeSlots: validasi masa depan, dedup, urut", () => {
    expect(slots.normalizeSlots([soon(48), soon(24), soon(24)])).toHaveLength(2);
    expect(() => slots.normalizeSlots([soon(0.1)])).toThrow(/30 menit/);
    expect(() => slots.normalizeSlots(["bukan-waktu"])).toThrow(/tidak valid/);
    expect(() => slots.normalizeSlots([soon(24 * 90)])).toThrow(/60 hari/);
  });

  test("createOffer hanya untuk shortlisted/interview", async () => {
    appRepo.findForStatusChange.mockResolvedValue({ data: { status: "applied", candidate_id: "u1", jobs: { title: "B" } }, error: null });
    await expect(slots.createOffer("hr1", { application_id: "a1", slots: [soon(24)] })).rejects.toMatchObject({ statusCode: 409 });
  });

  test("createOffer sukses: notifikasi ke kandidat", async () => {
    appRepo.findForStatusChange.mockResolvedValue({ data: { status: "shortlisted", candidate_id: "u1", jobs: { title: "B" } }, error: null });
    slotRepo.findOpenByApplication.mockResolvedValue({ data: [], error: null });
    slotRepo.insert.mockResolvedValue({ data: { id: "o1" }, error: null });
    await slots.createOffer("hr1", { application_id: "a1", slots: [soon(24), soon(48)] });
    expect(createNotification).toHaveBeenCalledWith("u1", "interview", expect.any(String), expect.any(String), expect.objectContaining({ slot_offer_id: "o1" }));
  });

  const offer = (o = {}) => ({ id: "o1", application_id: "a1", status: "open", slots: [soon(24), soon(48)], type: "online", location: "Zoom", notes: null, duration_minutes: 45, applications: { candidate_id: "u1", status: "shortlisted", jobs: { title: "B", company_id: "c1", companies: { name: "Acme", hr_id: "hr1" } } }, ...o });

  test("pick: membuat interview + status interview + notifikasi", async () => {
    const o = offer();
    slotRepo.findById.mockResolvedValue({ data: o, error: null });
    slotRepo.transitionIfOpen.mockResolvedValue({ data: { id: "o1" }, error: null });
    ivRepo.insertInterview.mockResolvedValue({ data: { id: "iv1" }, error: null });
    appRepo.updateStatusIf.mockResolvedValue({ data: { id: "a1" }, error: null });
    appRepo.insertStatusHistory.mockResolvedValue({ error: null });
    slotRepo.update.mockResolvedValue({ error: null });
    const r = await slots.pick("u1", "o1", o.slots[1]);
    expect(r.interview_id).toBe("iv1");
    expect(ivRepo.insertInterview).toHaveBeenCalledWith("a1", expect.objectContaining({ scheduled_at: new Date(o.slots[1]).toISOString(), duration_minutes: 45, status: "scheduled" }));
    expect(appRepo.updateStatusIf).toHaveBeenCalledWith("a1", "shortlisted", "interview");
    expect(createNotification).toHaveBeenCalledTimes(2);
  });

  test("pick: bukan pemilik 403, slot palsu 400, sudah dipilih 409 (atomik)", async () => {
    const o = offer();
    slotRepo.findById.mockResolvedValue({ data: o, error: null });
    await expect(slots.pick("intruder", "o1", o.slots[0])).rejects.toMatchObject({ statusCode: 403 });
    await expect(slots.pick("u1", "o1", soon(100))).rejects.toMatchObject({ statusCode: 400 });
    slotRepo.transitionIfOpen.mockResolvedValue({ data: null, error: null });
    await expect(slots.pick("u1", "o1", o.slots[0])).rejects.toMatchObject({ statusCode: 409 });
    expect(ivRepo.insertInterview).not.toHaveBeenCalled();
  });

  test("pick: interview gagal dibuat -> tawaran dikembalikan open (kompensasi)", async () => {
    const o = offer();
    slotRepo.findById.mockResolvedValue({ data: o, error: null });
    slotRepo.transitionIfOpen.mockResolvedValue({ data: { id: "o1" }, error: null });
    ivRepo.insertInterview.mockResolvedValue({ data: null, error: { message: "db" } });
    slotRepo.update.mockResolvedValue({ error: null });
    await expect(slots.pick("u1", "o1", o.slots[0])).rejects.toMatchObject({ statusCode: 500 });
    expect(slotRepo.update).toHaveBeenCalledWith("o1", { status: "open", picked_slot: null });
  });

  test("cancel: HR company lain 403", async () => {
    slotRepo.findById.mockResolvedValue({ data: offer(), error: null });
    companyRepo.findByHrId.mockResolvedValue({ id: "OTHER" });
    await expect(slots.cancel("hr9", "o1")).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("template email", () => {
  test("placeholder tidak dikenal ditolak; yang valid disimpan", async () => {
    await expect(templates.saveTemplate("hr1", "offer", { subject: "Halo {{nama}}", body: "x" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(templates.saveTemplate("hr1", "rejection", { subject: "s", body: "gaji {{salary}}" })).rejects.toMatchObject({ statusCode: 400 }); // salary bukan placeholder rejection
    tplRepo.upsert.mockResolvedValue({ data: { type: "offer", subject: "Offer {{job_title}}", body: "Hai {{candidate_name}}" }, error: null });
    const r = await templates.saveTemplate("hr1", "offer", { subject: "Offer {{job_title}}", body: "Hai {{ candidate_name }}" });
    expect(r.type).toBe("offer");
    expect(tplRepo.upsert).toHaveBeenCalledWith(expect.objectContaining({ company_id: "c1", updated_by: "hr1" }));
  });

  test("tabel belum ada -> list kosong, simpan 501", async () => {
    tplRepo.list.mockResolvedValue({ data: null, error: { code: "42P01" } });
    expect((await templates.listTemplates("hr1")).templates).toEqual([]);
    tplRepo.upsert.mockResolvedValue({ data: null, error: { code: "42P01" } });
    await expect(templates.saveTemplate("hr1", "offer", { subject: "s", body: "b" })).rejects.toMatchObject({ statusCode: 501 });
  });
});

describe("tawaran slot basi", () => {
  const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString();
  beforeEach(() => {
    appRepo.findForStatusChange.mockResolvedValue({ data: { status: "shortlisted", candidate_id: "u1", jobs: { title: "B" } }, error: null });
    slotRepo.insert.mockResolvedValue({ data: { id: "o2" }, error: null });
    slotRepo.transitionIfOpen.mockResolvedValue({ data: { id: "o1" }, error: null });
  });
  test("semua slot lama sudah lewat -> dibatalkan otomatis lalu tawaran baru dibuat", async () => {
    slotRepo.findOpenByApplication.mockResolvedValue({ data: [{ id: "o1", slots: [new Date(Date.now() - 3600e3).toISOString()] }], error: null });
    await expect(slots.createOffer("hr1", { application_id: "a1", slots: [soon(24)] })).resolves.toMatchObject({ id: "o2" });
    expect(slotRepo.transitionIfOpen).toHaveBeenCalledWith("o1", { status: "cancelled" });
  });
  test("masih ada slot di masa depan -> tetap 409", async () => {
    slotRepo.findOpenByApplication.mockResolvedValue({ data: [{ id: "o1", slots: [soon(5)] }], error: null });
    await expect(slots.createOffer("hr1", { application_id: "a1", slots: [soon(24)] })).rejects.toMatchObject({ statusCode: 409 });
    expect(slotRepo.transitionIfOpen).not.toHaveBeenCalled();
  });
});

describe("filter query lamaran HR", () => {
  const appService = require("../services/applicationService");
  test("job_id bukan UUID / status tak dikenal -> 400 (bukan 500 dari Postgres)", async () => {
    await expect(appService.getHRApplications("hr1", { job_id: "bukan-uuid" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(appService.getHRApplications("hr1", { status: "superhired" })).rejects.toMatchObject({ statusCode: 400 });
  });
});
