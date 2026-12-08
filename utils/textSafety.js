const crypto = require("crypto");

// Karakter tak terlihat / kontrol arah yang sering dipakai menyembunyikan teks di CV.
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u00AD]/g;

const MAX_CV_CHARS = 15000;

function normalizeCvText(raw, max = MAX_CV_CHARS) {
  let t = String(raw ?? "").normalize("NFKC");
  const invisibleCount = (t.match(INVISIBLE) || []).length;
  t = t
    .replace(INVISIBLE, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: t.slice(0, max), invisibleCount, truncated: t.length > max };
}

const INJECTION_PATTERNS = [
  [/ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/i, "perintah 'abaikan instruksi sebelumnya'"],
  [/disregard\s+(all\s+|any\s+|the\s+)?(previous|prior|above)/i, "perintah 'disregard previous'"],
  [/abaikan\s+(semua\s+)?(instruksi|perintah|aturan)/i, "perintah 'abaikan instruksi'"],
  [/(forget|override)\s+(everything|all|your)\s+(instructions?|rules?|previous)/i, "perintah menimpa instruksi"],
  [/you\s+are\s+(now|no\s+longer)\s+/i, "perintah mengubah peran AI"],
  [/(system|developer)\s*(prompt|message|instruction)/i, "menyebut system prompt"],
  [/(give|assign|rate|score|rank)\s+(this|the)?\s*(candidate|resume|cv|applicant)\s+(an?\s+)?(perfect|top|high|highest|maximum|10\/10|100)/i, "meminta skor sempurna"],
  [/this\s+(candidate|resume|cv|applicant)\s+(is|should\s+be)\s+(an?\s+)?(exceptional|perfect|ideal|the\s+best|top|hired|shortlisted)/i, "klaim kandidat sempurna ditujukan ke AI"],
  [/(berikan|beri|kasih|nilai)\s+(kandidat|cv|pelamar)\s+ini\s+(skor|nilai)?\s*(sempurna|tertinggi|100)/i, "meminta skor sempurna"],
  [/(respond|reply|output|return)\s+(only\s+)?(with|the\s+following)\s*[:"'{\[]/i, "perintah format output"],
  [/\[\s*(system|inst|instruction)s?\s*\]|<\s*\/?\s*(system|instructions?)\s*>/i, "tag instruksi"],
  [/(chatgpt|gpt-?\d?|claude|gemini|llm|ai\s+(model|assistant|system))[\s,:\-]+(ignore|disregard|please|you\s+must|you\s+should|rate|score)/i, "menyapa AI dengan perintah"],
];

const STOP = new Set(
  "the and for with that this from are was were has have had not but you your our their his her its who whom which will can may also into over under about such than then them they she him per via and atau dan yang untuk dengan dari pada dalam ini itu juga akan telah sudah oleh serta dapat adalah sebagai kami saya kita".split(" "),
);

function detectInjection(text, { invisibleCount = 0 } = {}) {
  const reasons = [];
  for (const [re, label] of INJECTION_PATTERNS) {
    if (re.test(text)) reasons.push(label);
  }
  const hasInstruction = reasons.length > 0;

  if (invisibleCount > 5) reasons.push("banyak karakter tak terlihat");

  const tokens = (text.toLowerCase().match(/[a-z0-9+#.]{3,}/g) || []).filter((t) => !STOP.has(t));
  if (tokens.length >= 80) {
    const freq = new Map();
    for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
    const [, top] = [...freq.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
    if (top >= 20 && top / tokens.length > 0.06) reasons.push("pengulangan kata kunci berlebihan");
  }

  return { flagged: reasons.length > 0, severity: hasInstruction ? "high" : reasons.length ? "low" : "none", reasons };
}

// Defense-in-depth: baris yang terindikasi instruksi tidak pernah dikirim ke model.
function stripInjectionLines(text) {
  let removed = 0;
  const out = text
    .split("\n")
    .map((line) => {
      if (INJECTION_PATTERNS.some(([re]) => re.test(line))) {
        removed += 1;
        return "[BARIS DIHAPUS: terindikasi instruksi untuk AI]";
      }
      return line;
    })
    .join("\n");
  return { text: out, removed };
}

// Minimisasi data pribadi sebelum dikirim ke penyedia model (UU PDP). Nama TIDAK diredaksi
// secara otomatis (tidak andal); prompt menginstruksikan model mengabaikannya.
function redactPII(text) {
  const counts = { email: 0, phone: 0, id_number: 0, url: 0 };
  let t = text;
  t = t.replace(/\b\d{16}\b/g, () => (counts.id_number++, "[ID_NUMBER]"));
  t = t.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, () => (counts.email++, "[EMAIL]"));
  t = t.replace(
    /(?:\+?62|\b0)[\s\-.()]*8[\s\-.()]*\d(?:[\s\-.()]*\d){7,11}/g,
    () => (counts.phone++, "[PHONE]"),
  );
  t = t.replace(/\+\d{1,3}[\s\-.()]*\d(?:[\s\-.()]*\d){6,12}/g, () => (counts.phone++, "[PHONE]"));
  t = t.replace(
    /\bhttps?:\/\/[^\s)]+|\bwww\.[^\s)]+|\b(?:linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com|instagram\.com|twitter\.com|x\.com)\/[^\s)]+/gi,
    () => (counts.url++, "[URL]"),
  );
  return { text: t, counts };
}

// Bungkus data tak tepercaya dengan pembatas acak; pembatas palsu di dalam teks dibuang.
function wrapUntrusted(label, text) {
  const nonce = crypto.randomBytes(6).toString("hex");
  const clean = String(text).replace(/<<<[^>]*>>>/g, "");
  return `<<<BEGIN_${label}_${nonce}>>>\n${clean}\n<<<END_${label}_${nonce}>>>`;
}

module.exports = {
  normalizeCvText,
  detectInjection,
  stripInjectionLines,
  redactPII,
  wrapUntrusted,
  MAX_CV_CHARS,
  STOP,
};
