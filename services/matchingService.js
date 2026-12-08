// Matching DETERMINIK dan bisa dijelaskan (tanpa LLM): skill fit + relevansi teks + kecocokan pengalaman.
// Menggantikan pencocokan substring lama ("java" tidak lagi cocok dengan "javascript").
const { tokenize } = require("../utils/keywords");
const { getSection, HEADINGS } = require("./atsChecks");

const ALIASES = {
  js: "javascript", ecmascript: "javascript", ts: "typescript", node: "node.js", nodejs: "node.js",
  "node js": "node.js", reactjs: "react", "react.js": "react", nextjs: "next.js", "next js": "next.js",
  vuejs: "vue", "vue.js": "vue", expressjs: "express", "express.js": "express", postgres: "postgresql",
  psql: "postgresql", mongo: "mongodb", k8s: "kubernetes", ml: "machine learning", ai: "artificial intelligence",
  "ci/cd": "cicd", "ci cd": "cicd", gcp: "google cloud", "golang": "go", "c sharp": "c#", dotnet: ".net",
  "tailwindcss": "tailwind css", tailwind: "tailwind css", "rest api": "rest", restful: "rest", "rest apis": "rest",
  ui: "ui design", ux: "ux design", "scikit-learn": "scikit-learn", sklearn: "scikit-learn", tf: "tensorflow",
};

function canon(skill) {
  const s = String(skill || "").toLowerCase().trim().replace(/\s+/g, " ");
  return ALIASES[s] || s;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function phraseInText(phrase, lowerText) {
  const p = canon(phrase);
  if (!p) return false;
  const variants = new Set([p, ...Object.entries(ALIASES).filter(([, v]) => v === p).map(([k]) => k)]);
  for (const v of variants) {
    const re = new RegExp(`(?<![a-z0-9+#])${esc(v)}(?![a-z0-9+#])`, "i");
    if (re.test(lowerText)) return true;
  }
  return false;
}

function skillFit(jobSkills, candidateSkills, cvText) {
  const wanted = [...new Set((jobSkills || []).map((s) => String(s).trim()).filter(Boolean))];
  if (wanted.length === 0) return null;
  const have = new Set((candidateSkills || []).map((s) => canon(typeof s === "string" ? s : s?.name)));
  const lower = String(cvText || "").toLowerCase();
  const matched = [];
  const missing = [];
  for (const s of wanted) {
    if (have.has(canon(s)) || phraseInText(s, lower)) matched.push(s);
    else missing.push(s);
  }
  return { score: Math.round((matched.length / wanted.length) * 100), matched, missing };
}

function cosine(aTokens, bTokens) {
  const tf = (arr) => {
    const m = new Map();
    for (const t of arr) m.set(t, (m.get(t) || 0) + 1);
    return m;
  };
  const a = tf(aTokens);
  const b = tf(bTokens);
  let dot = 0, na = 0, nb = 0;
  for (const [, v] of a) na += (1 + Math.log(v)) ** 2;
  for (const [, v] of b) nb += (1 + Math.log(v)) ** 2;
  for (const [t, v] of a) if (b.has(t)) dot += (1 + Math.log(v)) * (1 + Math.log(b.get(t)));
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function textRelevance(cvText, job) {
  const jd = [job.title, job.description, job.requirements].filter(Boolean).join("\n");
  if (!jd.trim()) return null;
  const cos = cosine(tokenize(cvText), tokenize(jd));
  // Kemiripan teks CV vs lowongan jarang >0.5; skala agar 0.45 ~ 100.
  return { score: Math.max(0, Math.min(100, Math.round((cos / 0.45) * 100))) };
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, mei: 4, may: 4, jun: 5, jul: 6, agu: 7, aug: 7, sep: 8, okt: 9, oct: 9, nov: 10, des: 11, dec: 11 };
const M = "(jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun(?:i|e)?|jul(?:i|y)?|agu(?:stus)?|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?)";
const RANGE = new RegExp(
  `\\b(?:${M}\\.?\\s+)?((?:19|20)\\d{2})\\s*(?:-|–|—|to|sampai|s\\/d|sd|hingga)\\s*(?:${M}\\.?\\s+)?((?:19|20)\\d{2}|present|sekarang|saat ini|now|current|kini)`,
  "gi",
);

function monthIndex(name) {
  return name ? (MONTHS[name.slice(0, 3).toLowerCase()] ?? 0) : null;
}

function estimateYears(cvText, now = new Date()) {
  const section = getSection(cvText, HEADINGS.experience);
  if (!section) return null;
  const intervals = [];
  for (const m of section.matchAll(RANGE)) {
    const [, m1, y1, m2, y2] = m;
    const start = Number(y1) * 12 + (monthIndex(m1) ?? 0);
    const isNow = /^(present|sekarang|saat ini|now|current|kini)$/i.test(y2);
    const end = isNow ? now.getFullYear() * 12 + now.getMonth() : Number(y2) * 12 + (monthIndex(m2) ?? 11);
    if (end >= start && end - start <= 12 * 40) intervals.push([start, end]);
  }
  if (!intervals.length) return null;
  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [cs, ce] = intervals[0];
  for (const [s, e] of intervals.slice(1)) {
    if (s <= ce) ce = Math.max(ce, e);
    else {
      total += ce - cs;
      [cs, ce] = [s, e];
    }
  }
  total += ce - cs;
  return Math.round((total / 12) * 10) / 10;
}

function requiredYears(job) {
  const t = `${job.requirements || ""}\n${job.description || ""}`;
  const m = t.match(/(?:min(?:imal|imum)?\.?\s*)?(\d{1,2})\s*\+?\s*(?:years?|yrs?|tahun)\b/i);
  return m ? Number(m[1]) : null;
}

const LEVEL_YEARS = { junior: 1, "mid-level": 4, mid: 4, senior: 7 };

function experienceFit(cvText, job, experienceLevel) {
  const need = requiredYears(job);
  if (need === null) return null;
  let have = estimateYears(cvText);
  let source = "calculated from date ranges in the CV";
  if (have === null && experienceLevel) {
    have = LEVEL_YEARS[String(experienceLevel).toLowerCase()] ?? null;
    source = "estimated from experience level";
  }
  if (have === null) return null;
  const score = Math.max(0, Math.min(100, Math.round((have / need) * 100)));
  return { score, haveYears: have, needYears: need, source };
}

const WEIGHTS = { skills: 0.5, relevance: 0.3, experience: 0.2 };
// Bila embedding tersedia, faktor semantik ikut dihitung dan bobot dibagi ulang.
const WEIGHTS_SEMANTIC = { skills: 0.4, relevance: 0.1, semantic: 0.3, experience: 0.2 };

function computeMatch({ cvText, candidateSkills = [], job, experienceLevel, semanticScore = null }) {
  const skills = skillFit(job.skills, candidateSkills, cvText);
  const relevance = textRelevance(cvText, job);
  const experience = experienceFit(cvText, job, experienceLevel);

  const semantic = semanticScore === null || semanticScore === undefined ? null : { score: semanticScore };
  const weights = semantic ? WEIGHTS_SEMANTIC : WEIGHTS;
  const parts = { skills, relevance, experience, ...(semantic ? { semantic } : {}) };
  let wsum = 0;
  let acc = 0;
  for (const [k, p] of Object.entries(parts)) {
    if (p) {
      wsum += weights[k];
      acc += weights[k] * p.score;
    }
  }
  const score = wsum ? Math.round(acc / wsum) : 0;

  const explanation = [];
  if (skills) explanation.push(`${skills.matched.length} of ${skills.matched.length + skills.missing.length} requested skills match.`);
  if (skills?.missing.length) explanation.push(`Not visible in the CV: ${skills.missing.slice(0, 6).join(", ")}.`);
  if (relevance) explanation.push(`CV content similarity to the job description: ${relevance.score}/100.`);
  if (semantic) explanation.push(`Semantic (embedding) similarity between the CV and the job: ${semantic.score}/100.`);
  if (experience) explanation.push(`About ${experience.haveYears} years of experience vs ${experience.needYears} requested (${experience.source}).`);

  return {
    score,
    matched: skills?.matched || [],
    missing: skills?.missing || [],
    breakdown: { skills, relevance, experience, ...(semantic ? { semantic } : {}) },
    weights,
    explanation,
    method: semantic ? "skill+text+semantic+experience v2" : "skill+text+experience v1",
  };
}

module.exports = { computeMatch, skillFit, estimateYears, requiredYears, canon, phraseInText };
