const { GoogleGenAI } = require("@google/genai");
const { LLMError } = require("./errors");

// SDK baru (@google/genai) menggantikan @google/generative-ai yang sudah deprecated.
let client = null;
let clientKey = null;

function getClient() {
  const key = process.env.GEMINI_KEY;
  if (!client || clientKey !== key) {
    client = new GoogleGenAI({ apiKey: key });
    clientKey = key;
  }
  return client;
}

function toContents(messages) {
  return messages.map((m) => ({
    role: m.role === "assistant" || m.role === "model" ? "model" : "user",
    parts: [{ text: String(m.content ?? "") }],
  }));
}

function mapError(err) {
  if (err instanceof LLMError) return err;
  const msg = err?.message || "Gemini error";
  if (err?.name === "AbortError" || /aborted|abort/i.test(msg)) {
    return new LLMError("Timeout memanggil Gemini", { code: "timeout", retryable: true });
  }
  const status = Number(err?.status ?? err?.code) || undefined;
  // 429 (kuota) tidak di-retry di model yang sama -- lebih cepat pindah ke model/provider lain.
  const retryable = (status && status >= 500) || /ECONNRESET|ETIMEDOUT|fetch failed|network/i.test(msg);
  return new LLMError(msg, { status, code: String(status || "error"), retryable: !!retryable });
}

async function generate({ model, system, messages, json, temperature, maxOutputTokens, signal }) {
  try {
    const res = await getClient().models.generateContent({
      model,
      contents: toContents(messages),
      config: {
        systemInstruction: system || undefined,
        temperature,
        maxOutputTokens,
        ...(json ? { responseMimeType: "application/json" } : {}),
        abortSignal: signal,
      },
    });
    return res.text;
  } catch (err) {
    throw mapError(err);
  }
}

module.exports = { generate, mapError };
