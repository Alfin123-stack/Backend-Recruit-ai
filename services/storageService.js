const supabase = require("../config/supabase");
const { ValidationError, ForbiddenError, NotFoundError } = require("../utils/errors");

const bucket = () => process.env.CV_BUCKET || "cv_candidate";
const MAX_BYTES = 5 * 1024 * 1024;

function pathFromUrl(input) {
  const m = String(input).match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/([^?]+)/);
  if (m && m[1] === bucket()) return decodeURIComponent(m[2]);
  return null;
}

/** Terima path atau URL storage lama; pastikan file milik user yang login (cegah mengacu ke CV orang lain). */
function resolveCvPath(input, userId) {
  if (!input) throw new ValidationError("File CV wajib diunggah");
  let path = /^https?:\/\//i.test(input) ? pathFromUrl(input) : input;
  if (!path) throw new ValidationError("Lokasi file CV tidak valid");
  path = String(path).replace(/^\/+/, "");
  if (path.includes("..") || path.includes("\\")) throw new ValidationError("Lokasi file CV tidak valid");
  if (!path.startsWith(`${userId}/`)) throw new ForbiddenError("File CV bukan milikmu");
  if (!/\.pdf$/i.test(path)) throw new ValidationError("Hanya file PDF yang didukung");
  return path;
}

async function downloadCv(path) {
  const { data, error } = await supabase.storage.from(bucket()).download(path);
  if (error || !data) throw new ValidationError("File CV tidak ditemukan di penyimpanan. Unggah ulang CV-mu.");
  const buf = Buffer.from(await data.arrayBuffer());
  if (buf.length > MAX_BYTES) throw new ValidationError("Ukuran CV maksimal 5MB");
  if (buf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new ValidationError("File bukan PDF yang valid");
  return buf;
}

async function createSignedUrl(path, expiresIn = 300) {
  const { data, error } = await supabase.storage.from(bucket()).createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) throw new NotFoundError("CV tidak dapat dibuka");
  return data.signedUrl;
}

// Baris lama menyimpan URL publik; baris baru menyimpan path. URL eksternal (bukan bucket kita) dikembalikan apa adanya.
async function signedUrlForStored(stored, expiresIn = 300) {
  if (/^https?:\/\//i.test(stored) && !pathFromUrl(stored)) return stored;
  return createSignedUrl(pathFromUrl(stored) || stored, expiresIn);
}

async function removeFiles(paths) {
  if (!paths?.length) return;
  await supabase.storage.from(bucket()).remove(paths);
}

async function listUserFiles(userId) {
  const { data } = await supabase.storage.from(bucket()).list(userId, { limit: 1000 });
  return (data || []).map((f) => `${userId}/${f.name}`);
}

module.exports = { resolveCvPath, downloadCv, createSignedUrl, signedUrlForStored, removeFiles, listUserFiles, pathFromUrl, MAX_BYTES };
