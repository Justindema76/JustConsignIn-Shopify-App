// Groups sold items into the bars of the Reports sales chart: one bar a day
// for a week or month, one a month for a year or all time (one a year once
// "all time" runs past two years).

const pad = (value) => String(value).padStart(2, '0');
const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const text = (date, options) => date.toLocaleDateString('en-CA', options);

export function salesBuckets(items, period, amountOf, now = new Date()) {
  const dated = items.filter((item) => /^\d{4}-\d{2}-\d{2}/.test(String(item.dateSold || '')));
  const buckets = [];
  let length = 10; // how much of YYYY-MM-DD names a bar

  if (period === 'week' || period === 'month') {
    for (let back = period === 'week' ? 6 : 29; back >= 0; back -= 1) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
      const label = text(date, { month: 'short', day: 'numeric' });
      buckets.push({ key: dayKey(date), label, title: label });
    }
  } else {
    const first = dated.map((item) => item.dateSold).sort()[0] || dayKey(now);
    const monthsBack = (now.getFullYear() - Number(first.slice(0, 4))) * 12 + now.getMonth() - (Number(first.slice(5, 7)) - 1);
    const count = period === 'year' ? 13 : Math.max(6, monthsBack + 1);
    if (count > 24) {
      length = 4;
      for (let year = Number(first.slice(0, 4)); year <= now.getFullYear(); year += 1) {
        buckets.push({ key: String(year), label: String(year), title: String(year) });
      }
    } else {
      length = 7;
      for (let back = count - 1; back >= 0; back -= 1) {
        const date = new Date(now.getFullYear(), now.getMonth() - back, 1);
        buckets.push({
          key: dayKey(date).slice(0, 7),
          label: text(date, { month: 'short' }),
          title: text(date, { month: 'long', year: 'numeric' }),
        });
      }
    }
  }

  const byKey = new Map(buckets.map((bucket) => [bucket.key, Object.assign(bucket, { total: 0, count: 0 })]));
  for (const item of dated) {
    // A sale saved with tomorrow's date (late evening) goes in the last bar.
    const key = item.dateSold.slice(0, length);
    const bucket = byKey.get(key) || (key > buckets.at(-1).key ? buckets.at(-1) : null);
    if (!bucket) continue;
    bucket.total += amountOf(item);
    bucket.count += 1;
  }
  return buckets;
}
