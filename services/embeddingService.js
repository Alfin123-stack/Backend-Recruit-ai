// Embedding semantik (opsional). Aktif bila EMBEDDINGS_ENABLED=true dan GEMINI_KEY ada.
// Kegagalan embedding TIDAK pernah menggagalkan analisis/apply: fungsi mengembalikan null dan matching
// memakai faktor lain. Vektor dinormalisasi (panjang 1) sehingga cosine = dot product.
const { GoogleGenAI } = require("@google/genai");
const logger = require("../utils/logger");

const DIM = 768;
let client = null;
let clientKey = null;

const enabled = () => String(process.env.EMBEDDINGS_ENABLED || "").toLowerCase() === "true" && !!process.env.GEMINI_KEY;

function getClient() {
  if (!client || clientKey !== process.env.GEMINI_KEY) {
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_KEY });
    clientKey = process.env.GEMINI_KEY;
  }
  return client;
}

function normalize(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

async function embed(text, taskType) {
  if (!enabled() || !String(text || "").trim()) return null;
  try {
    const call = getClient().models.embedContent({
      model: process.env.EMBEDDING_MODEL || "gemini-embedding-001",
      contents: String(text).slice(0, 8000),
      config: { taskType, outputDimensionality: DIM },
    });
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error("embedding timeout")), 12000));
    const res = await Promise.race([call, timeout]);
    const values = res?.embeddings?.[0]?.values;
    if (!Array.isArray(values) || values.length === 0) return null;
    return normalize(values);
  } catch (err) {
    logger.warn({ err: err.message }, "Embedding gagal, dilewati");
    return null;
  }
}

const embedDocument = (t) => embed(t, "RETRIEVAL_DOCUMENT");
const embedQuery = (t) => embed(t, "RETRIEVAL_QUERY");

function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

// Embedding teks yang berkaitan biasanya ber-cosine ~0.55-0.85. Dipetakan ke 0-100 (heuristik; kalibrasi
// dengan data nyata Anda -- ubah SEMANTIC_LOW/SEMANTIC_HIGH lewat env bila perlu).
function similarityToScore(cos) {
  const lo = Number(process.env.SEMANTIC_LOW) || 0.45;
  const hi = Number(process.env.SEMANTIC_HIGH) || 0.85;
  return Math.max(0, Math.min(100, Math.round(((cos - lo) / (hi - lo)) * 100)));
}

const toPgVector = (v) => `[${v.map((x) => Number(x.toFixed(6))).join(",")}]`;

module.exports = { enabled, embedDocument, embedQuery, cosine, similarityToScore, toPgVector, normalize, DIM };
