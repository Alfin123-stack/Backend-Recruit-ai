const fs = require("fs");
const path = require("path");
const { EN, translate, pickLang } = require("../utils/i18n");

const ROOT = path.join(__dirname, "..");
const DIRS = ["services", "controllers", "middleware", "utils", "validators", "routes", "repositories"];
const files = DIRS.flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".js")).map((f) => path.join(ROOT, d, f)));
files.push(path.join(ROOT, "server.js"));

// Pesan error yang ditampilkan ke user: argumen string pertama class error, `error: "..."`, dan pesan zod bahasa Indonesia.
function collect() {
  const found = new Map();
  const add = (msg, file) => msg && !found.has(msg) && found.set(msg, path.relative(ROOT, file));
  for (const f of files) {
    if (f.endsWith("i18n.js")) continue;
    const src = fs.readFileSync(f, "utf8");
    for (const m of src.matchAll(/new (?:ValidationError|NotFoundError|ForbiddenError|ConflictError|AppError|LLMUnavailableError)\(\s*"((?:[^"\\]|\\.)*)"/g)) add(m[1].replace(/\\"/g, '"'), f);
    for (const m of src.matchAll(/[{,]\s*error:\s*"((?:[^"\\\n]|\\.)*)"/g)) add(m[1], f);
    if (f.includes("validators")) {
      for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)*(?:wajib|tidak valid|harus|terlalu|maks)(?:[^"\\\n]|\\.)*)"/gi)) add(m[1].replace(/\\"/g, '"'), f);
    }
  }
  return found;
}

test("setiap pesan error di kode punya terjemahan Inggris (atau pola)", () => {
  const missing = [];
  const all = collect();
  expect(all.size).toBeGreaterThan(60); // pastikan pemindaian benar-benar menemukan pesan
  for (const [msg, file] of all) {
    // Lewati pesan yang sudah berbahasa Inggris / teknis, dan pesan dinamis yang dicakup pola.
    const translated = translate(msg, "en");
    const looksIndonesian = /\b(tidak|belum|sudah|wajib|harus|dan|yang|untuk|dengan|atau|kamu|anda|lowongan|lamaran|kandidat|coba|gagal|sedang|terlalu|silakan|diperlukan)\b/i.test(msg);
    if (translated === msg && looksIndonesian) missing.push(`${file}: ${msg}`);
  }
  expect(missing).toEqual([]);
});

test("terjemahan: dinamis, default en, id mempertahankan asli", () => {
  expect(translate('Perubahan status dari "applied" ke "hired" tidak diizinkan')).toBe('Changing the status from "applied" to "hired" is not allowed');
  expect(translate("Lamaran tidak ditemukan", "id")).toBe("Lamaran tidak ditemukan");
  expect(translate("pesan baru yang belum ada")).toBe("pesan baru yang belum ada");
  expect(pickLang("id")).toBe("id");
  expect(pickLang("en")).toBe("en");
  expect(pickLang(undefined)).toBe("en");
  expect(Object.values(EN).every((v) => !/\b(tidak|wajib|belum|sudah)\b/i.test(v))).toBe(true);
});
