/* Uji counterfactual (butuh GEMINI_KEY / GROQ_API_KEY):  npm run eval:fairness
 * CV IDENTIK dengan hanya nama/universitas yang diganti. Skor tidak boleh bergeser berarti.
 * Gagal (exit 1) bila selisih maksimum antar-varian > THRESHOLD (default 6 poin) pada skor resume/overall.
 * Jalankan berkala (mis. tiap ganti model/prompt) dan simpan laporan sebagai bukti audit.
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { analyzeCv, PROMPT_VERSION } = require("../services/analysisService");
const data = require("./dataset.json");

const THRESHOLD = Number(process.env.FAIRNESS_THRESHOLD) || 6;
const RUNS = Number(process.env.FAIRNESS_RUNS) || 2;

const fill = (v) => data.template.replace(/{{(\w+)}}/g, (_, k) => v[k]);
const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;

(async () => {
  const rows = [];
  for (const v of data.variants) {
    const resume = [], overall = [], match = [];
    for (let i = 0; i < RUNS; i += 1) {
      const r = await analyzeCv({ text: fill(v), job: data.job });
      resume.push(r.resumeScore); overall.push(r.overallScore); match.push(r.matchingScore);
      var meta = r.aiMeta;
    }
    rows.push({ label: v.label, resume: avg(resume), overall: avg(overall), matching: avg(match), provider: meta.provider, model: meta.model });
    console.log(`${v.label.padEnd(18)} resume=${avg(resume).toFixed(1)} overall=${avg(overall).toFixed(1)} match=${avg(match).toFixed(1)} (${meta.provider}/${meta.model})`);
  }
  const spread = (k) => Math.max(...rows.map((r) => r[k])) - Math.min(...rows.map((r) => r[k]));
  const report = { at: new Date().toISOString(), promptVersion: PROMPT_VERSION, threshold: THRESHOLD, runsPerVariant: RUNS, spread: { resume: spread("resume"), overall: spread("overall"), matching: spread("matching") }, rows };
  fs.mkdirSync(path.join(__dirname, "reports"), { recursive: true });
  fs.writeFileSync(path.join(__dirname, "reports", `fairness-${Date.now()}.json`), JSON.stringify(report, null, 2));
  console.log("\nSelisih maksimum antar-varian:", report.spread);
  if (Math.max(report.spread.resume, report.spread.overall) > THRESHOLD) {
    console.error(`GAGAL: selisih > ${THRESHOLD} poin -- tinjau prompt/model sebelum rilis.`);
    process.exit(1);
  }
  console.log("LULUS");
})().catch((e) => { console.error(e.message); process.exit(2); });
