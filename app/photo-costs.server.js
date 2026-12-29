// What photo checks cost to run, worked out from the usage Claude reports with
// each reply. The Claude Console bill is the final word; this is for pricing.
import db from './db.server.js';

// Dollars per million tokens, from Anthropic's price list (December 2026).
// The fallback models are here because a refused photo is tried on one of them.
const OPUS = { input: 5, output: 25, cached: 0.5 };
const PRICES = {
  'claude-opus-5-6': { input: 4, output: 20, cached: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cached: 0.2 },
  'claude-opus-5': OPUS,
  'claude-opus-4-8': OPUS,
};
const SEARCH = 0.01;
const UNITS = 10000; // stored in ten-thousandths of a dollar

function tokenCost(usage, model) {
  const price = PRICES[model] || OPUS;
  const written = usage.cache_creation_input_tokens || 0;
  const longWritten = Math.min(written, usage.cache_creation?.ephemeral_1h_input_tokens || 0);
  return ((usage.input_tokens || 0) * price.input
    + (written - longWritten) * price.input * 1.25
    + longWritten * price.input * 2
    + (usage.cache_read_input_tokens || 0) * price.cached
    + (usage.output_tokens || 0) * price.output) / 1e6;
}

// Dollars for one reply. The totals on a reply only cover the model that
// answered, so after a fallback each try is added up on its own.
export function replyCost({ model, usage }) {
  if (!usage) return 0;
  const tries = usage.iterations || [];
  const tokens = tries.some((entry) => entry.type === 'fallback_message')
    ? tries.reduce((sum, entry) => sum + tokenCost(entry, entry.model || model), 0)
    : tokenCost(usage, model);
  return tokens * (usage.inference_geo === 'us' ? 1.1 : 1) + (usage.server_tool_use?.web_search_requests || 0) * SEARCH;
}

// Adds up one check, which can take more than one reply. The check has already
// been answered by the time this saves, so a problem here is only logged.
export function startBill({ shop, photos }, { client = db } = {}) {
  let dollars = 0;
  let searches = 0;
  let replies = 0;
  let finished = true;
  return {
    total: () => dollars,
    add(reply, whole = true) {
      replies += 1;
      dollars += replyCost(reply);
      searches += reply.usage?.server_tool_use?.web_search_requests || 0;
      if (!whole) finished = false;
    },
    async save() {
      if (!replies) return;
      try {
        await client.photoCost.create({ data: { shop, photos, searches, finished, cost: Math.round(dollars * UNITS) } });
      } catch (error) {
        console.error('Photo cost not saved', error?.message);
      }
    },
  };
}

const dollars = (units) => (units || 0) / UNITS;

// Everything the cost box shows. The average covers every check so far, so it
// doesn't start over on the 1st.
export async function costSummary({ client = db, now = new Date() } = {}) {
  const month = { createdAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) } };
  const [all, cutOff, last, stores] = await Promise.all([
    client.photoCost.aggregate({ where: { finished: true }, _count: { _all: true }, _avg: { cost: true }, _min: { cost: true }, _max: { cost: true } }),
    client.photoCost.count({ where: { ...month, finished: false } }),
    client.photoCost.findFirst({ orderBy: { id: 'desc' } }),
    client.photoCost.groupBy({ by: ['shop'], where: month, _count: { _all: true }, _sum: { cost: true }, orderBy: { _sum: { cost: 'desc' } } }),
  ]);
  return {
    checks: all._count._all,
    average: dollars(all._avg.cost),
    lowest: dollars(all._min.cost),
    highest: dollars(all._max.cost),
    cutOff,
    last: last && { cost: dollars(last.cost), searches: last.searches, photos: last.photos, finished: last.finished },
    month: {
      cost: dollars(stores.reduce((sum, store) => sum + store._sum.cost, 0)),
      checks: stores.reduce((sum, store) => sum + store._count._all, 0),
      stores: stores.map((store) => ({ name: store.shop.replace('.myshopify.com', ''), checks: store._count._all, cost: dollars(store._sum.cost) })),
    },
  };
}
