const companyRepository = require("../repositories/companyRepository");
const { createNotification } = require("../controllers/notificationController");
const logger = require("../utils/logger");

// Kirim notifikasi ke SELURUH tim HR company (pemilik + anggota), bukan hanya pemilik. `fallbackHrId` dipakai bila
// daftar anggota tidak bisa dibaca (mis. tabel company_members belum dimigrasi).
async function notifyCompanyHr(companyId, fallbackHrId, type, title, message, metadata) {
  let ids = [];
  try {
    ids = (companyId && (await companyRepository.listHrIds(companyId))) || [];
  } catch (err) {
    logger.warn({ err: err.message, companyId }, "Gagal membaca anggota tim; notifikasi ke pemilik saja");
  }
  if (ids.length === 0 && fallbackHrId) ids = [fallbackHrId];
  await Promise.all([...new Set(ids)].map((id) => createNotification(id, type, title, message, metadata)));
}

module.exports = { notifyCompanyHr };
