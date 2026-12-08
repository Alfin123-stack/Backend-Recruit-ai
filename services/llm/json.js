const { LLMError } = require("./errors");

// Parser JSON yang toleran: buang pagar markdown, lalu fallback ke potongan {...} terluar.
function parseJsonLoose(text) {
  let t = String(text ?? "").trim();
  t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    /* lanjut ke fallback */
  }
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(t.slice(start, end + 1));
    } catch {
      /* jatuh ke error di bawah */
    }
  }
  throw new LLMError("Respons bukan JSON yang valid", { code: "bad_json", retryable: false });
}

module.exports = { parseJsonLoose };
