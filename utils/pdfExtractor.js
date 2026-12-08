// pdf-parse v2 mengekspor kelas PDFParse (API v1 `pdf(buffer)` sudah tidak ada -- file lama rusak).
//
// Library ini dimuat SAAT DIPAKAI (lazy), bukan saat server start. pdf-parse v2 membutuhkan @napi-rs/canvas (binary native);
// bila gagal dimuat di serverless, hanya proses baca PDF yang gagal -- bukan seluruh API (termasuk /health) yang crash.
// Di Vercel, @napi-rs/canvas dan pdf-parse harus ikut dibundel lewat "includeFiles" di vercel.json.
let PDFParse;
function loadPdfParse() {
  if (!PDFParse) ({ PDFParse } = require("pdf-parse"));
  return PDFParse;
}

async function extractText(buffer, { maxPages = 10 } = {}) {
  const Parser = loadPdfParse();
  const parser = new Parser({ data: buffer });
  try {
    const result = await parser.getText({ first: maxPages });
    return { text: result.text || "", pages: result.total || 0 };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

module.exports = { extractText };