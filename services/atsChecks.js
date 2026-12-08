// Cek ATS DETERMINIK -- dihitung dengan kode, bukan ditebak LLM. Item yang tidak mungkin
// diverifikasi dari teks polos (tabel, kolom, header/footer tersembunyi) sengaja tidak diklaim.
const { extractKeywords } = require("../utils/keywords");

const HEADINGS = {
  experience: /^(?:work\s+)?(?:experience|work history|employment(?: history)?|pengalaman(?: kerja)?|riwayat pekerjaan|projects?|proyek)\s*:?\s*$/im,
  education: /^(?:education|pendidikan|riwayat pendidikan|academic background)\s*:?\s*$/im,
  skills: /^(?:technical\s+)?(?:skills?|keahlian|kemampuan|keterampilan|kompetensi|tech stack)\s*:?\s*$/im,
  summary: /^(?:professional\s+)?(?:summary|profile|about me|objective|ringkasan|profil|tentang saya|ringkasan profesional)\s*:?\s*$/im,
};

const ANY_HEADING = new RegExp(
  `^(?:${Object.values(HEADINGS)
    .map((r) => r.source.replace(/^\^|\$$/g, ""))
    .join("|")}|certifications?|sertifikasi|languages?|bahasa|awards?|penghargaan|organi[sz]ations?|organisasi|references?|referensi)\\s*:?\\s*$`,
  "im",
);

function getSection(text, headingRe) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => headingRe.test(l.trim()));
  if (start < 0) return null;
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (ANY_HEADING.test(lines[i].trim())) break;
    out.push(lines[i]);
  }
  return out.join("\n");
}

const MONTH = "(?:jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun(?:i|e)?|jul(?:i|y)?|agu(?:stus)?|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|oct(?:ober)?|nov(?:ember)?|des(?:ember)?|dec(?:ember)?)";

function dateStyles(text) {
  const styles = new Set();
  if (new RegExp(`\\b${MONTH}\\.?\\s+(?:19|20)\\d{2}\\b`, "i").test(text)) styles.add("month-name");
  if (/\b(?:0?[1-9]|1[0-2])\s*[\/.-]\s*(?:19|20)\d{2}\b/.test(text)) styles.add("mm/yyyy");
  if (/\b(?:19|20)\d{2}\s*[\/-]\s*(?:0[1-9]|1[0-2])\b/.test(text)) styles.add("yyyy-mm");
  const mentions = (text.match(/\b(?:19|20)\d{2}\b/g) || []).length;
  return { styles, mentions };
}

function runAtsChecks({ text, injection, jobKeywords = null }) {
  const words = (text.match(/\S+/g) || []).length;
  const lower = text.toLowerCase();
  const checks = [];
  const add = (label, ok, tip, weight) => checks.push({ label, ok, tip: ok ? "" : tip, weight });

  add(
    "CV text is readable and a reasonable length",
    words >= 120 && words <= 1800,
    words < 120
      ? "Very little text could be read. Make sure the PDF is not a scan or image and that the CV is complete."
      : "The CV is too long. Keep it concise (1–2 pages) and focus on relevant achievements.",
    15,
  );

  const hasExp = HEADINGS.experience.test(text);
  const hasEdu = HEADINGS.education.test(text);
  const hasSkills = HEADINGS.skills.test(text);
  const missing = [!hasExp && "Experience", !hasEdu && "Education", !hasSkills && "Skills"].filter(Boolean);
  add(
    "Standard headings present (Experience, Education, Skills)",
    missing.length === 0,
    `Add clear headings for: ${missing.join(", ")}. ATS systems read structure from standard headings.`,
    15,
  );

  const hasEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text);
  const hasPhone = /(?:\+?62|\b0)[\s\-.()]*8[\s\-.()]*\d(?:[\s\-.()]*\d){7,11}|\+\d{1,3}[\s\-.()]*\d(?:[\s\-.()]*\d){6,12}/.test(text);
  add(
    "Complete contact details (email and phone)",
    hasEmail && hasPhone,
    `Add your ${[!hasEmail && "email", !hasPhone && "phone number"].filter(Boolean).join(" and ")} at the top of the CV.`,
    10,
  );

  add(
    "Professional summary present",
    HEADINGS.summary.test(text),
    "Add 2–3 sentences at the top summarising your target role and main strengths.",
    10,
  );

  let kwOk;
  let kwTip;
  if (jobKeywords && jobKeywords.length >= 5) {
    const hit = jobKeywords.filter((k) => lower.includes(k)).length;
    const ratio = hit / jobKeywords.length;
    kwOk = ratio >= 0.35;
    kwTip = `Only ${hit} of ${jobKeywords.length} keywords from the job appear in the CV. Add relevant terms that honestly reflect your experience.`;
  } else {
    const skillsSection = getSection(text, HEADINGS.skills) || "";
    const items = skillsSection.split(/[,\n•·|;]/).map((s) => s.trim()).filter((s) => s.length > 1);
    kwOk = new Set(items.map((s) => s.toLowerCase())).size >= 5;
    kwTip = "List at least 5 specific skills (languages, tools, methods) in the Skills section.";
  }
  add(jobKeywords ? "Job keywords detected" : "Specific skills listed", kwOk, kwTip, 15);

  const { styles, mentions } = dateStyles(text);
  add(
    "Consistent date format",
    mentions >= 2 && styles.size <= 1,
    mentions < 2
      ? "No employment/education periods were detected. Write date ranges (e.g. Jan 2022 – Dec 2023)."
      : "Date formats are mixed. Pick one format (e.g. 'Jan 2022') and use it throughout.",
    10,
  );

  add(
    "Professional links present (LinkedIn / GitHub / portfolio)",
    /(linkedin\.com|github\.com|gitlab\.com|behance\.net|dribbble\.com|portfolio|portofolio|https?:\/\/)/i.test(text),
    "Add a LinkedIn, GitHub or portfolio link so recruiters can verify your work.",
    10,
  );

  add(
    "No hidden text or suspicious instructions",
    !injection?.flagged,
    "Unusual patterns were detected (invisible characters, keyword stuffing, or sentences aimed at AI). Remove them so the CV is not flagged.",
    15,
  );

  const total = checks.reduce((s, c) => s + c.weight, 0);
  const earned = checks.filter((c) => c.ok).reduce((s, c) => s + c.weight, 0);
  return {
    checks: checks.map(({ label, ok, tip }) => ({ label, ok, tip })),
    score: Math.round((earned / total) * 100),
  };
}

module.exports = { runAtsChecks, getSection, HEADINGS, extractKeywords };
