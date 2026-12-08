const CV = `Budi Santoso
budi@example.com | +62 812 3456 7890 | linkedin.com/in/budi | github.com/budi

SUMMARY
Backend developer with 3 years of experience building REST APIs with Node.js and PostgreSQL.

EXPERIENCE
PT Maju Jaya - Backend Developer (Jan 2022 - Present)
Built REST APIs serving 50k users; reduced latency by 40% using caching.
Led migration of 12 services to Docker, cutting deploy time from 30 to 8 minutes.
CV Kreatif - Intern (Jun 2021 - Dec 2021)
Implemented authentication and role-based access for an internal dashboard.

EDUCATION
Universitas Dinamika Bangsa - Teknik Informatika (Sep 2018 - Jul 2022)

SKILLS
Node.js, Express, PostgreSQL, Docker, JavaScript, TypeScript, React, Redis, Git
${"Responsible for writing clean, tested and documented code across several backend services and internal tools. ".repeat(3)}
`;

const JOB = {
  title: "Backend Developer",
  description: "Kami mencari backend developer untuk membangun REST API dengan Node.js dan PostgreSQL.",
  requirements: "Minimal 2 tahun pengalaman. Menguasai Node.js, PostgreSQL, Docker.",
  skills: ["Node.js", "PostgreSQL", "Docker", "Java", "Kubernetes"],
};

const LLM_OK = {
  resumeScore: 82, impactScore: 78, readabilityScore: 80, experienceLevel: "Mid-level",
  jobTitle: "Backend Developer", aiSummary: "Backend developer dengan pengalaman API.",
  skills: [{ name: "Node.js", level: 85 }, { name: "PostgreSQL", level: 65 }, { name: "Docker", level: 65 }],
  categories: [{ label: "Struktur CV", score: 80, feedback: "Baik" }],
  strengths: ["Pencapaian terukur"], improvements: ["Tambahkan sertifikasi"],
  lineFeedback: [{ section: "Experience", line: "reduced latency by 40%", type: "good", tip: "Bagus" }],
  writingSuggestions: [],
};

module.exports = { CV, JOB, LLM_OK };
