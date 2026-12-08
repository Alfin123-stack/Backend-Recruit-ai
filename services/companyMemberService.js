const companyRepository = require("../repositories/companyRepository");
const userRepository = require("../repositories/userRepository");
const { ForbiddenError, NotFoundError, ValidationError, ConflictError } = require("../utils/errors");

// Hanya PEMILIK company (companies.hr_id) yang boleh mengelola anggota tim.
async function requireOwner(hrId) {
  const company = await companyRepository.findOwnedByHrId(hrId);
  if (!company) throw new ForbiddenError("Hanya pemilik company yang dapat mengelola anggota tim");
  return company;
}

async function listMembers(hrId) {
  const company = await companyRepository.findByHrId(hrId);
  if (!company) return [];
  const { data, error } = await companyRepository.listMembers(company.id);
  if (error) {
    if (companyRepositoryMissing(error)) return [];
    throw error;
  }
  return (data || []).map((m) => ({
    user_id: m.user_id,
    role: m.role,
    full_name: m.users?.full_name || null,
    email: m.users?.email || null,
    created_at: m.created_at,
  }));
}

function companyRepositoryMissing(error) {
  return error.code === "42P01" || error.code === "PGRST205";
}

async function addMember(hrId, email) {
  const company = await requireOwner(hrId);
  const user = await userRepository.findByEmail(email);
  if (!user) throw new NotFoundError("Pengguna dengan email tersebut belum terdaftar");
  if (user.role !== "hr") throw new ValidationError("Pengguna tersebut bukan akun HR");
  if (user.id === hrId) throw new ValidationError("Kamu sudah menjadi pemilik company ini");

  const alreadyOwner = await companyRepository.findOwnedByHrId(user.id);
  if (alreadyOwner) throw new ConflictError("Pengguna tersebut sudah memiliki company sendiri");

  const { data, error } = await companyRepository.addMember(company.id, user.id, "recruiter", hrId);
  if (error) {
    if (error.code === "23505") throw new ConflictError("Pengguna sudah menjadi anggota tim");
    throw error;
  }
  return { user_id: data.user_id, role: data.role, email: user.email, full_name: user.full_name };
}

async function removeMember(hrId, userId) {
  const company = await requireOwner(hrId);
  const { error } = await companyRepository.removeMember(company.id, userId);
  if (error) throw error;
  return { ok: true };
}

module.exports = { listMembers, addMember, removeMember };
