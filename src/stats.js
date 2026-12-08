
function startOfUtcDay(now, daysAgo) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
}

function dailyCutoff(days, now = new Date()) {
  return startOfUtcDay(now, days - 1).toISOString();
}

function fillDailyClicks(rows, days = 14, now = new Date()) {
  const counts = new Map(rows.map((r) => [r.day, Number(r.count)]));
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = startOfUtcDay(now, i).toISOString().slice(0, 10);
    out.push({ day, count: counts.get(day) || 0 });
  }
  return out;
}

module.exports = { dailyCutoff, fillDailyClicks };
