const { z } = require("zod");

jest.mock("@google/genai", () => {
  const generateContent = jest.fn();
  return { GoogleGenAI: jest.fn(() => ({ models: { generateContent } })), __generateContent: generateContent };
});

const genai = require("@google/genai");
const llm = require("../services/llm");

const schema = z.object({ ok: z.coerce.number() });
const groqOk = (content) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) });
const groqErr = (status) => ({ ok: false, status, json: async () => ({ error: { message: "boom" } }) });

beforeEach(() => {
  llm._resetForTests();
  genai.__generateContent.mockReset();
  global.fetch = jest.fn();
});

test("memakai Gemini bila sukses", async () => {
  genai.__generateContent.mockResolvedValue({ text: '{"ok": 1}' });
  const r = await llm.generateJSON({ system: "s", prompt: "p", schema });
  expect(r.data).toEqual({ ok: 1 });
  expect(r.meta.provider).toBe("gemini");
  expect(global.fetch).not.toHaveBeenCalled();
});

test("jatuh ke model fallback Gemini lalu ke Groq", async () => {
  const err = Object.assign(new Error("quota"), { status: 429 });
  genai.__generateContent.mockRejectedValue(err);
  global.fetch.mockResolvedValue(groqOk('```json\n{"ok": 2}\n```'));
  const r = await llm.generateJSON({ system: "s", prompt: "p", schema });
  expect(r.data).toEqual({ ok: 2 });
  expect(r.meta.provider).toBe("groq");
  expect(genai.__generateContent).toHaveBeenCalledTimes(2); // model utama + fallback
  const body = JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(body.response_format).toEqual({ type: "json_object" });
  expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer test-groq");
});

test("respons tidak sesuai skema -> pindah ke provider berikutnya", async () => {
  genai.__generateContent.mockResolvedValue({ text: '{"nope": true}' });
  global.fetch.mockResolvedValue(groqOk('{"ok": 3}'));
  const r = await llm.generateJSON({ system: "s", prompt: "p", schema });
  expect(r.data.ok).toBe(3);
  expect(r.meta.provider).toBe("groq");
});

test("semua gagal -> LLMUnavailableError 503", async () => {
  genai.__generateContent.mockRejectedValue(Object.assign(new Error("x"), { status: 500 }));
  global.fetch.mockResolvedValue(groqErr(503));
  await expect(llm.generateJSON({ system: "s", prompt: "p", schema })).rejects.toMatchObject({ statusCode: 503 });
});

test("circuit breaker melewati model yang berulang gagal", async () => {
  genai.__generateContent.mockRejectedValue(Object.assign(new Error("gone"), { status: 404 }));
  global.fetch.mockResolvedValue(groqOk('{"ok": 1}'));
  for (let i = 0; i < 3; i += 1) await llm.generateJSON({ system: "s", prompt: "p", schema });
  genai.__generateContent.mockClear();
  await llm.generateJSON({ system: "s", prompt: "p", schema });
  expect(genai.__generateContent).not.toHaveBeenCalled(); // kedua model Gemini dilewati
});

test("urutan provider bisa dibalik lewat env", async () => {
  process.env.LLM_PROVIDER_ORDER = "groq,gemini";
  global.fetch.mockResolvedValue(groqOk('{"ok": 9}'));
  const r = await llm.generateJSON({ system: "s", prompt: "p", schema });
  delete process.env.LLM_PROVIDER_ORDER;
  expect(r.meta.provider).toBe("groq");
});

test("generateText memetakan peran assistant->model untuk Gemini", async () => {
  genai.__generateContent.mockResolvedValue({ text: "halo" });
  const r = await llm.generateText({ system: "s", messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }] });
  expect(r.data).toBe("halo");
  const arg = genai.__generateContent.mock.calls[0][0];
  expect(arg.contents.map((c) => c.role)).toEqual(["user", "model", "user"]);
});

test("anggaran waktu total: percobaan berikutnya dilewati bila waktu habis", async () => {
  process.env.LLM_TOTAL_BUDGET_MS = "3500";
  process.env.LLM_TIMEOUT_MS = "2500";
  // Gemini 'menggantung' sampai di-abort -> memakan hampir seluruh anggaran
  genai.__generateContent.mockImplementation((req) => new Promise((_, rej) => req.config.abortSignal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })))));
  global.fetch.mockResolvedValue(groqOk('{"ok": 1}'));
  const t0 = Date.now();
  await expect(llm.generateJSON({ system: "s", prompt: "p", schema })).rejects.toMatchObject({ statusCode: 503 });
  delete process.env.LLM_TOTAL_BUDGET_MS;
  delete process.env.LLM_TIMEOUT_MS;
  expect(Date.now() - t0).toBeLessThan(4500); // tidak menunggu 4 x timeout
  expect(global.fetch).not.toHaveBeenCalled(); // sisa anggaran < 3 dtk -> Groq pun dilewati (terdokumentasi)
}, 10000);

test("Gemini menggantung: timeout tidak diulang, Groq tetap kebagian waktu", async () => {
  process.env.LLM_TIMEOUT_MS = "800";
  process.env.LLM_TOTAL_BUDGET_MS = "6000";
  process.env.LLM_TRANSIENT_RETRIES = "1"; // retry aktif, tetapi tidak berlaku untuk timeout
  genai.__generateContent.mockImplementation((req) => new Promise((_, rej) => req.config.abortSignal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" })))));
  global.fetch.mockResolvedValue(groqOk('{"ok": 5}'));
  const t0 = Date.now();
  const r = await llm.generateJSON({ system: "s", prompt: "p", schema });
  delete process.env.LLM_TIMEOUT_MS; delete process.env.LLM_TOTAL_BUDGET_MS; process.env.LLM_TRANSIENT_RETRIES = "0";
  expect(r.meta.provider).toBe("groq");
  expect(genai.__generateContent).toHaveBeenCalledTimes(2); // 1 kali per model Gemini, tanpa retry
  expect(Date.now() - t0).toBeLessThan(2500);
}, 10000);
