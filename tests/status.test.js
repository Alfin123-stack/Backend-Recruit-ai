const { assertTransition, TRANSITIONS, VALID_STATUSES } = require("../services/applicationStatus");

const app = (status, extra = {}) => ({ status, offer_status: null, offer_expires_at: null, ...extra });

test("semua status punya aturan transisi", () => {
  expect(Object.keys(TRANSITIONS).sort()).toEqual([...VALID_STATUSES].sort());
});

test("transisi normal diizinkan", () => {
  expect(() => assertTransition(app("applied"), "shortlisted")).not.toThrow();
  expect(() => assertTransition(app("shortlisted"), "interview")).not.toThrow();
  expect(() => assertTransition(app("interview"), "evaluated")).not.toThrow();
  expect(() => assertTransition(app("rejected"), "review")).not.toThrow();
});

test("lompat status ditolak (applied -> hired, hired -> applied)", () => {
  expect(() => assertTransition(app("applied"), "hired")).toThrow(/tidak diizinkan/);
  expect(() => assertTransition(app("hired", { offer_status: "accepted" }), "applied")).toThrow(/tidak diizinkan/);
  expect(() => assertTransition(app("applied"), "offered")).toThrow(/tidak diizinkan/);
});

test("offered butuh offer pending & belum kedaluwarsa", () => {
  expect(() => assertTransition(app("evaluated"), "offered")).toThrow(/Offer belum dibuat/);
  expect(() => assertTransition(app("evaluated", { offer_status: "pending" }), "offered")).not.toThrow();
  const past = new Date(Date.now() - 1000).toISOString();
  expect(() => assertTransition(app("evaluated", { offer_status: "pending", offer_expires_at: past }), "offered")).toThrow(/kedaluwarsa/);
});

test("hired hanya setelah offer diterima; offer diterima tidak bisa dimundurkan", () => {
  expect(() => assertTransition(app("offered", { offer_status: "pending" }), "hired")).toThrow(/offer diterima/i);
  expect(() => assertTransition(app("offered", { offer_status: "accepted" }), "hired")).not.toThrow();
  expect(() => assertTransition(app("offered", { offer_status: "accepted" }), "rejected")).toThrow(/diterima kandidat/);
});

test("onboard hanya dari hired; onboard terminal", () => {
  expect(() => assertTransition(app("hired", { offer_status: "accepted" }), "onboard")).not.toThrow();
  expect(() => assertTransition(app("shortlisted"), "onboard")).toThrow();
  expect(() => assertTransition(app("onboard"), "rejected")).toThrow();
});
