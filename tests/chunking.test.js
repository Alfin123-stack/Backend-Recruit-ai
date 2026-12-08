// `.in()` dengan ribuan UUID membuat URL terlalu panjang. Pastikan id dipecah dan hasilnya digabung dengan benar.
const calls = [];
jest.mock("../config/supabase", () => ({
  from: (table) => {
    const q = { table, _in: null };
    q.select = () => q;
    q.order = () => q;
    q.in = (col, ids) => { q._in = ids; return q; };
    q.then = (resolve) => {
      calls.push({ table, n: q._in.length });
      const data = q._in.map((id) => (table === "users" ? { id, full_name: id, email: id } : { application_id: id, status: "scheduled", scheduled_at: new Date(2026, 0, 1 + (Number(id.slice(1)) % 7)).toISOString() }));
      resolve({ data, error: null });
    };
    return q;
  },
}));
const userRepo = require("../repositories/userRepository");
const ivRepo = require("../repositories/interviewRepository");

const ids = Array.from({ length: 250 }, (_, i) => `a${i}`);

test("users.findByIds memecah 250 id menjadi 3 permintaan (<=100) dan menghapus duplikat", async () => {
  calls.length = 0;
  const rows = await userRepo.findByIds([...ids, ...ids]);
  expect(calls.map((c) => c.n)).toEqual([100, 100, 50]);
  expect(rows).toHaveLength(250);
});

test("interviews.findByApplicationIds: dipecah, digabung, urut global berdasarkan scheduled_at", async () => {
  calls.length = 0;
  const { data, error } = await ivRepo.findByApplicationIds(ids);
  expect(error).toBeNull();
  expect(calls.map((c) => c.n)).toEqual([100, 100, 50]);
  expect(data).toHaveLength(250);
  const times = data.map((r) => new Date(r.scheduled_at).getTime());
  expect(times).toEqual([...times].sort((a, b) => a - b));
});

test("daftar kosong tidak memanggil database", async () => {
  calls.length = 0;
  expect(await userRepo.findByIds([])).toEqual([]);
  expect((await ivRepo.findByApplicationIds([])).data).toEqual([]);
  expect(calls).toHaveLength(0);
});
