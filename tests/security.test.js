jest.mock("../repositories/interviewRepository");
jest.mock("../repositories/companyRepository");
jest.mock("../repositories/jobRepository");
jest.mock("../repositories/userRepository");
jest.mock("../controllers/notificationController", () => ({ createNotification: jest.fn() }));

const ivRepo = require("../repositories/interviewRepository");
const companyRepo = require("../repositories/companyRepository");
const interviewService = require("../services/interviewService");
const { resolveCvPath } = require("../services/storageService");
const { toCsv } = require("../utils/csv");

test("PUT interview milik company lain -> 403 (IDOR diperbaiki)", async () => {
  ivRepo.findById.mockResolvedValue({ data: { application_id: "a1", status: "scheduled" }, error: null });
  companyRepo.findByHrId.mockResolvedValue({ id: "c-attacker" });
  ivRepo.findApplicationForOwnership.mockResolvedValue({ id: "a1", jobs: { company_id: "c-victim" } });
  await expect(interviewService.updateInterview("hr-x", "iv1", { status: "cancelled" })).rejects.toMatchObject({ statusCode: 403 });
  expect(ivRepo.updateInterviewById).not.toHaveBeenCalled();
});

test("ICS: hanya pemilik; berisi VEVENT valid dan teks di-escape", async () => {
  const iv = { id: "iv1", scheduled_at: "2026-12-10T03:00:00Z", duration_minutes: 45, type: "online", location: "Zoom; ruang 1", notes: "Bawa, KTP", round: "HR", status: "scheduled", applications: { candidate_id: "u1", jobs: { title: "Backend", company_id: "c1", companies: { name: "Acme" } } } };
  ivRepo.findFullById.mockResolvedValue({ data: iv, error: null });
  const ics = await interviewService.getInterviewIcs({ id: "u1", role: "candidate" }, "iv1");
  expect(ics).toMatch(/BEGIN:VEVENT/);
  expect(ics).toMatch(/DTSTART:20261210T030000Z/);
  expect(ics).toMatch(/DTEND:20261210T034500Z/);
  expect(ics).toMatch(/LOCATION:Zoom\\; ruang 1/);
  await expect(interviewService.getInterviewIcs({ id: "u2", role: "candidate" }, "iv1")).rejects.toMatchObject({ statusCode: 403 });
});

describe("resolveCvPath", () => {
  test("hanya file milik sendiri", () => {
    expect(resolveCvPath("u1/123_cv.pdf", "u1")).toBe("u1/123_cv.pdf");
    expect(() => resolveCvPath("u2/cv.pdf", "u1")).toThrow();
    expect(() => resolveCvPath("u1/../u2/cv.pdf", "u1")).toThrow();
    expect(() => resolveCvPath("u1/cv.exe", "u1")).toThrow(/PDF/);
  });
  test("URL publik lama dikonversi ke path", () => {
    expect(resolveCvPath("https://x.supabase.co/storage/v1/object/public/cv_candidate/u1/a%20b.pdf", "u1")).toBe("u1/a b.pdf");
    expect(() => resolveCvPath("https://evil.com/u1/a.pdf", "u1")).toThrow();
  });
});

test("CSV mencegah formula injection", () => {
  const csv = toCsv([{ n: '=HYPERLINK("http://evil")', s: ["a", { name: "b" }] }], [{ label: "N", key: "n" }, { label: "S", key: "s" }]);
  expect(csv).toMatch(/"'=HYPERLINK/);
  expect(csv).toMatch(/"a; b"/);
});

test("sanitize: tag script dibuang dari body, tetapi teks CV biasa dengan simbol tetap terbaca", () => {
  const sanitize = require("../middleware/sanitize");
  const req = { body: { text: "Backend dev. Latency <5ms, C++ & Go. <script>alert(1)</script>" } };
  sanitize(req, {}, () => {});
  expect(req.body.text).not.toMatch(/<script/i);
  expect(req.body.text).toMatch(/C\+\+/);
  expect(req.body.text).toMatch(/Go/);
});
