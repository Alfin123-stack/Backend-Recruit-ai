const { CV, JOB } = require("./fixtures");
const { runAtsChecks } = require("../services/atsChecks");
const { detectInjection } = require("../utils/textSafety");
const { computeMatch, skillFit, estimateYears, canon } = require("../services/matchingService");
const { extractKeywords } = require("../utils/keywords");

test("cek ATS deterministik pada CV contoh", () => {
  const r = runAtsChecks({ text: CV, injection: detectInjection(CV) });
  expect(r.checks).toHaveLength(8);
  const byLabel = Object.fromEntries(r.checks.map((c) => [c.label, c.ok]));
  expect(byLabel["Standard headings present (Experience, Education, Skills)"]).toBe(true);
  expect(byLabel["Complete contact details (email and phone)"]).toBe(true);
  expect(byLabel["Professional summary present"]).toBe(true);
  expect(r.score).toBeGreaterThanOrEqual(70);
});

test("CV kosong/scan gagal cek teks & heading", () => {
  const r = runAtsChecks({ text: "tiny text", injection: { flagged: false } });
  expect(r.checks[0].ok).toBe(false);
  expect(r.score).toBeLessThan(40);
});

test("'java' tidak cocok dengan 'javascript'", () => {
  const f = skillFit(["Java"], [{ name: "JavaScript" }], "I know javascript and typescript");
  expect(f.matched).toEqual([]);
  expect(f.missing).toEqual(["Java"]);
});

test("alias skill dikenali (node = node.js, postgres = postgresql)", () => {
  expect(canon("NodeJS")).toBe("node.js");
  const f = skillFit(["Node.js", "PostgreSQL"], [{ name: "nodejs" }], "experience with postgres");
  expect(f.matched.sort()).toEqual(["Node.js", "PostgreSQL"]);
});

test("estimasi tahun pengalaman dari rentang tanggal (tanpa pendidikan)", () => {
  const y = estimateYears(CV, new Date("2026-12-01"));
  expect(y).toBeGreaterThan(4.5); // Jun 2021-Dec 2021 + Jan 2022-sekarang
  expect(y).toBeLessThan(5.9);
});

test("computeMatch menjelaskan skor dan skill yang kurang", () => {
  const m = computeMatch({ cvText: CV, candidateSkills: [{ name: "Node.js" }, { name: "PostgreSQL" }, { name: "Docker" }], job: JOB, experienceLevel: "Mid-level" });
  expect(m.matched).toEqual(expect.arrayContaining(["Node.js", "PostgreSQL", "Docker"]));
  expect(m.missing).toEqual(expect.arrayContaining(["Java", "Kubernetes"]));
  expect(m.score).toBeGreaterThan(50);
  expect(m.score).toBeLessThanOrEqual(100);
  expect(m.explanation.length).toBeGreaterThan(2);
});

test("keywords lowongan relevan", () => {
  expect(extractKeywords(JOB.description + JOB.requirements)).toEqual(expect.arrayContaining(["backend", "node.js", "postgresql"]));
});
