const { ConflictError } = require("../utils/errors");

const VALID_STATUSES = ["applied", "review", "shortlisted", "interview", "evaluated", "offered", "hired", "onboard", "rejected"];

// Transisi yang diizinkan. Sebelumnya HANYA UI yang membatasi; API menerima status apa pun kapan pun
// (mis. applied -> hired). Sekarang server yang memegang aturannya.
const TRANSITIONS = {
  applied: ["review", "shortlisted", "rejected"],
  review: ["applied", "shortlisted", "rejected"],
  shortlisted: ["interview", "rejected"],
  interview: ["evaluated", "rejected", "shortlisted"],
  evaluated: ["offered", "rejected", "interview"],
  offered: ["hired", "rejected", "evaluated"],
  hired: ["onboard"],
  onboard: [],
  rejected: ["applied", "review", "shortlisted"],
};

function assertTransition(app, to, now = new Date()) {
  const from = app.status;
  if (!(TRANSITIONS[from] || []).includes(to)) {
    throw new ConflictError(`Perubahan status dari "${from}" ke "${to}" tidak diizinkan`);
  }
  if (to === "offered") {
    if (app.offer_status !== "pending") {
      throw new ConflictError("Offer belum dibuat. Buat offer letter terlebih dahulu sebelum mengubah status ke offered.");
    }
    if (app.offer_expires_at && new Date(app.offer_expires_at) < now) {
      throw new ConflictError("Offer sudah kedaluwarsa. Buat offer baru.");
    }
  }
  if (to === "hired" && app.offer_status !== "accepted") {
    throw new ConflictError("Kandidat baru bisa berstatus hired setelah offer diterima.");
  }
  if (from === "offered" && app.offer_status === "accepted" && to !== "hired") {
    throw new ConflictError("Offer sudah diterima kandidat; status tidak bisa dimundurkan.");
  }
}

module.exports = { VALID_STATUSES, TRANSITIONS, assertTransition };
