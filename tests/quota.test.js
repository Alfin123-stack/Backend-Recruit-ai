// Kuota harian per akun. Modul dimuat ulang dengan env berbeda supaya nilai USER_DAILY_LIMIT yang diuji benar-benar terbaca.
function load(limit) {
  let mod;
  jest.isolateModules(() => {
    process.env.USER_DAILY_LIMIT = String(limit);
    mod = require("../middleware/rateLimiters");
  });
  return mod;
}

function run(mw, userId) {
  return new Promise((resolve) => {
    const res = {
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.code = c; return this; },
      json(b) { this.body = b; resolve({ code: this.code, body: b, headers: this.headers }); },
    };
    mw({ user: { id: userId } }, res, () => resolve({ code: 200, headers: res.headers }));
  });
}

afterAll(() => { delete process.env.USER_DAILY_LIMIT; });

test("USER_DAILY_LIMIT=2: panggilan ke-3 ditolak 429, akun lain tidak terpengaruh", async () => {
  const { aiDailyQuota } = load(2);
  expect((await run(aiDailyQuota, "q-a")).code).toBe(200);
  expect((await run(aiDailyQuota, "q-a")).code).toBe(200);
  const third = await run(aiDailyQuota, "q-a");
  expect(third.code).toBe(429);
  expect(third.headers["X-Daily-Remaining"]).toBe("0");
  expect((await run(aiDailyQuota, "q-b")).code).toBe(200);
});

test("USER_DAILY_LIMIT=0 benar-benar 0 (bug lama: 0 diganti default 30)", async () => {
  const { aiDailyQuota } = load(0);
  expect((await run(aiDailyQuota, "q-zero")).code).toBe(429);
});
