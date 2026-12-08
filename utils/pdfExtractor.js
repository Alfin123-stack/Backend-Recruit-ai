// pdf-parse v2 mengekspor kelas PDFParse (API v1 `pdf(buffer)` sudah tidak ada -- file lama rusak).
const { PDFParse } = require("pdf-parse");

async function extractText(buffer, { maxPages = 10 } = {}) {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText({ first: maxPages });
    return { text: result.text || "", pages: result.total || 0 };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

module.exports = { extractText };
