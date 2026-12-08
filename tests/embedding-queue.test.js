jest.mock("@google/genai", () => {
  const embedContent = jest.fn();
  return { GoogleGenAI: jest.fn(() => ({ models: { embedContent } })), __embedContent: embedContent };
});
const genai = require("@google/genai");
const emb = require("../services/embeddingService");
const { computeMatch } = require("../services/matchingService");
const { CV, JOB } = require("./fixtures");

beforeEach(() => { genai.__embedContent.mockReset(); delete process.env.EMBEDDINGS_ENABLED; });

test("dinonaktifkan secara default -> null tanpa memanggil API", async () => {
  expect(emb.enabled()).toBe(false);
  expect(await emb.embedDocument("halo")).toBeNull();
  expect(genai.__embedContent).not.toHaveBeenCalled();
});

test("aktif: vektor dinormalisasi, taskType & dimensi dikirim", async () => {
  process.env.EMBEDDINGS_ENABLED = "true";
  genai.__embedContent.mockResolvedValue({ embeddings: [{ values: [3, 4] }] });
  const v = await emb.embedQuery("backend engineer");
  expect(v).toEqual([0.6, 0.8]);
  const arg = genai.__embedContent.mock.calls[0][0];
  expect(arg.config).toEqual({ taskType: "RETRIEVAL_QUERY", outputDimensionality: 768 });
});

test("error API -> null (tidak melempar)", async () => {
  process.env.EMBEDDINGS_ENABLED = "true";
  genai.__embedContent.mockRejectedValue(new Error("quota"));
  expect(await emb.embedDocument("x")).toBeNull();
});

test("cosine & pemetaan skor", () => {
  expect(emb.cosine([1, 0], [1, 0])).toBe(1);
  expect(emb.cosine([1, 0], [0, 1])).toBe(0);
  expect(emb.cosine([1], [1, 0])).toBe(0); // dimensi beda
  expect(emb.similarityToScore(0.45)).toBe(0);
  expect(emb.similarityToScore(0.85)).toBe(100);
  expect(emb.similarityToScore(0.65)).toBe(50);
  expect(emb.toPgVector([0.1234567891, 1])).toBe("[0.123457,1]");
});

test("faktor semantik mengubah bobot dan tercatat di breakdown", () => {
  const base = computeMatch({ cvText: CV, candidateSkills: [{ name: "Node.js" }], job: JOB, experienceLevel: "Mid-level" });
  const sem = computeMatch({ cvText: CV, candidateSkills: [{ name: "Node.js" }], job: JOB, experienceLevel: "Mid-level", semanticScore: 100 });
  expect(base.breakdown.semantic).toBeUndefined();
  expect(sem.breakdown.semantic.score).toBe(100);
  expect(sem.method).toMatch(/semantic/);
  expect(sem.score).toBeGreaterThan(base.score); // skor semantik tinggi menaikkan hasil
  expect(Object.values(sem.weights).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
});

describe("antrean analisis", () => {
  // Builder minimal: semua metode filter mengembalikan this; await langsung = daftar/aksi, maybeSingle = klaim.
  const makeSupabase = (rows, claimOk = true) => {
    const calls = [];
    class Q {
      constructor(table) { this.t = table; this.op = "select"; this.v = undefined; }
      select() { return this; }
      update(v) { this.op = "update"; this.v = v; return this; }
      upsert(v) { this.op = "upsert"; this.v = v; return this; }
      eq() { return this; }
      lte() { return this; }
      order() { return this; }
      limit() { return this; }
      async maybeSingle() { calls.push([this.t, this.op, this.v]); return { data: claimOk ? { application_id: "x" } : null, error: null }; }
      then(resolve) {
        calls.push([this.t, this.op, this.v]);
        resolve(this.op === "select" ? { data: rows, error: null } : { error: null });
      }
    }
    return { from: (t) => new Q(t), calls };
  };

  test("sukses -> done; gagal -> pending + backoff; CV hilang -> failed", async () => {
    jest.resetModules();
    const sb = makeSupabase([{ application_id: "a1", attempts: 0 }, { application_id: "a2", attempts: 1 }, { application_id: "a3", attempts: 0 }]);
    jest.doMock("../config/supabase", () => sb);
    const reanalyzeSystem = jest.fn()
      .mockResolvedValueOnce({ overall_score: 80 })
      .mockRejectedValueOnce(Object.assign(new Error("AI down"), { statusCode: 503 }))
      .mockRejectedValueOnce(Object.assign(new Error("CV hilang"), { statusCode: 404 }));
    jest.doMock("../services/applicationService", () => ({ reanalyzeSystem }));
    const { processPending } = require("../services/analysisQueueService");
    const r = await processPending({ limit: 5, now: new Date("2026-12-01T00:00:00Z") });
    expect(r).toMatchObject({ processed: 3, done: 1, failed: 2 });
    const updates = sb.calls.filter((c) => c[0] === "analysis_queue" && c[1] === "update").map((c) => c[2]);
    expect(updates.find((u) => u.status === "done")).toBeTruthy();
    const retry = updates.find((u) => u.status === "pending" && u.attempts === 2);
    expect(new Date(retry.run_after).getTime()).toBe(new Date("2026-12-01T00:10:00Z").getTime()); // 5 * 2^(2-1) menit
    expect(updates.find((u) => u.status === "failed")).toBeTruthy(); // 404 -> terminal
  });

  test("klaim gagal (worker lain sudah ambil) -> dilewati", async () => {
    jest.resetModules();
    const sb = makeSupabase([{ application_id: "a1", attempts: 0 }], false);
    jest.doMock("../config/supabase", () => sb);
    const reanalyzeSystem = jest.fn();
    jest.doMock("../services/applicationService", () => ({ reanalyzeSystem }));
    const { processPending } = require("../services/analysisQueueService");
    const r = await processPending();
    expect(reanalyzeSystem).not.toHaveBeenCalled();
    expect(r.done + r.failed).toBe(0);
  });
});
