const { STOP } = require("./textSafety");

const GENERIC = new Set(
  "experience years year work working ability skills skill knowledge strong good excellent team teams responsible responsibilities requirements required preferred plus minimum minimal pengalaman tahun kemampuan keahlian mampu memiliki lulusan tanggung jawab kandidat posisi perusahaan kualifikasi".split(" "),
);

function tokenize(text) {
  return (String(text || "").toLowerCase().match(/[a-z][a-z0-9+#.]*[a-z0-9+#]|[a-z]/g) || []).filter(
    (t) => t.length >= 3 && !STOP.has(t),
  );
}

function extractKeywords(text, limit = 25) {
  const freq = new Map();
  for (const t of tokenize(text)) {
    if (GENERIC.has(t)) continue;
    freq.set(t, (freq.get(t) || 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([k]) => k);
}

module.exports = { tokenize, extractKeywords, GENERIC };
