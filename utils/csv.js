// CSV aman: cegah CSV/formula injection (sel yang diawali = + - @ dianggap formula oleh Excel/Sheets).
function cell(v) {
  if (v === null || v === undefined) return "";
  let s = Array.isArray(v) ? v.map((x) => (typeof x === "object" ? x?.name ?? "" : x)).join("; ") : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function toCsv(rows, columns) {
  const header = columns.map((c) => cell(c.label)).join(",");
  const body = rows.map((r) => columns.map((c) => cell(typeof c.value === "function" ? c.value(r) : r[c.key])).join(","));
  return `\uFEFF${[header, ...body].join("\r\n")}`;
}

module.exports = { toCsv };
