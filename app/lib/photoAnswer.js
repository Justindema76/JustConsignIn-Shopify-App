// Turns the reader's answer into what the screens show, and checks it on the
// way: the numbers must make sense, and a price only counts as "found online"
// when its page was really in the search results.

// Free photo credits a month. After that a store can buy more.
export const PHOTO_LIMITS = { TIER2: 5, MARKETPLACE: 10 };

// What a photo costs in credits. Writing the listing without looking up a price
// takes less work, so it's half.
export const FULL_CREDIT = 1;
export const WRITE_CREDIT = 0.5;
export const creditsFor = (state) => (state === 'priced' ? WRITE_CREDIT : FULL_CREDIT);

// Stores only pay for what they got: nothing when no item was found, and half
// when no price was.
export function creditsUsed(state, answer) {
  if (!answer.isItem) return 0;
  return answer.price ? creditsFor(state) : WRITE_CREDIT;
}

// 1 credit, ½ credit, 4½ credits. Credits only ever come in halves.
export function creditCount(amount) {
  const whole = Math.floor(amount);
  return amount % 1 ? `${whole || ''}½` : String(whole);
}
export const credits = (amount) => `${creditCount(amount)} ${amount === 0 || amount > 1 ? 'credits' : 'credit'}`;

// Justin's own stores aren't held to a limit.
export const OWNER_STORES = ['justinnovate-test.myshopify.com', 'justindematteis.myshopify.com'];
export const NO_LIMIT = 1000000;

// testing: the owner's store is on the test plan, so it acts like a customer's.
export function photoLimit(planKey, shop, testing = false) {
  if (OWNER_STORES.includes(shop) && !testing) return NO_LIMIT;
  return PHOTO_LIMITS[planKey] || 0;
}

const text = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const lines = (value, max) => (Array.isArray(value) ? value : []).map((line) => text(line, 160)).filter(Boolean).slice(0, max);

export function pageKey(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname.replace(/\/$/, '')}`.toLowerCase();
  } catch {
    return '';
  }
}

// Whole dollars once there's more than a few of them: $27, not $27.43.
export function tidyPrice(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || value > 1000000) return 0;
  if (value < 5) return Math.max(0.5, Math.round(value * 2) / 2);
  if (value < 100) return Math.round(value);
  return Math.round(value / 5) * 5;
}

// Adds each found price in the store's own currency, when there's a rate for it.
export function inStoreCurrency(found, currency, rates = {}) {
  return found.map((entry) => {
    if (entry.currency === currency) return { ...entry, local: entry.amount };
    const rate = Number(rates[entry.currency]);
    return rate > 0 ? { ...entry, local: Math.max(1, Math.round(entry.amount / rate)), converted: true } : entry;
  });
}

export function cleanAnswer(raw, searchedUrls = [], { categories, conditions }) {
  if (!raw || typeof raw !== 'object') return null;
  if (!raw.is_item || !text(raw.title, 120)) return { isItem: false };
  const searched = new Set(searchedUrls.map(pageKey).filter(Boolean));
  const seen = new Set();
  const found = (Array.isArray(raw.prices_found) ? raw.prices_found : [])
    .map((entry) => ({
      site: text(entry?.site, 40),
      url: String(entry?.url || ''),
      amount: Number(entry?.amount),
      currency: /^[A-Z]{3}$/.test(entry?.currency) ? entry.currency : 'USD',
      sold: entry?.sold === true,
      same: entry?.same === true,
    }))
    .filter((entry) => {
      const key = `${pageKey(entry.url)}|${entry.amount}`;
      if (!entry.site || !(entry.amount > 0) || !searched.has(pageKey(entry.url)) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.same - a.same)
    .slice(0, 6);

  const ends = [tidyPrice(raw.price_low), tidyPrice(raw.price_high)].sort((a, b) => a - b);
  const priced = raw.sure_enough_to_price === true && ends[0] > 0;
  return {
    isItem: true,
    item: {
      description: text(raw.title, 120),
      brand: text(raw.brand, 60),
      category: categories.includes(raw.category) ? raw.category : 'Other',
      type: text(raw.type, 60),
      condition: conditions.includes(raw.condition) ? raw.condition : 'Good',
      size: text(raw.size, 40),
    },
    text: String(raw.details || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500),
    tags: lines(raw.tags, 8).map((tag) => tag.replace(/,/g, '')).join(', '),
    price: priced ? { low: ends[0], middle: tidyPrice((ends[0] + ends[1]) / 2), high: ends[1] } : null,
    why: text(raw.why, 400),
    nextPhoto: text(raw.next_photo, 60),
    found,
    questions: lines(raw.questions, 3),
    checks: lines(raw.check_before_listing, 4),
    buyChecks: lines(raw.check_before_buying, 4),
  };
}

// Should they buy it? The most to pay is half of the low price, so they at
// least double their money before fees and shipping.
export function buyVerdict(price, cost) {
  const half = price.low / 2;
  const most = half >= 1 ? Math.floor(half) : half;
  if (cost === '' || cost === null || !(Number(cost) >= 0)) return { tone: 'none', most };
  const paid = Number(cost);
  if (paid <= most) return { tone: 'buy', most };
  return { tone: paid < price.low ? 'maybe' : 'skip', most };
}

const COMMON = new Set(['with', 'and', 'the', 'for', 'from', 'size', 'set', 'vintage', 'black', 'white', 'blue', 'green', 'brown', 'cream', 'small', 'medium', 'large', 'womens', 'mens', 'kids']);
const words = (value) => new Set(String(value || '').toLowerCase().replace(/['’]/g, '').split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !COMMON.has(word)));

const soldFor = (entry) => Number(entry.salePrice ?? entry.price ?? 0);

// What this store already sold that looks like the same thing: same brand
// (when there is one) and at least two words in common.
export function soldLikeThis(items, item) {
  const wanted = words(`${item.description} ${item.brand}`);
  const brand = String(item.brand || '').toLowerCase();
  const prices = (items || [])
    .filter((entry) => (entry.status === 'Sold' || entry.dateSold) && soldFor(entry) > 0)
    .filter((entry) => !brand || String(entry.brand || '').toLowerCase() === brand)
    .filter((entry) => [...words(`${entry.description} ${entry.brand}`)].filter((word) => wanted.has(word)).length >= 2)
    .map(soldFor);
  return prices.length ? { count: prices.length, low: Math.min(...prices), high: Math.max(...prices) } : null;
}

// Credits that can be bought at once, and what each pack costs. The cost is in
// units of the Shopify meter, which is $1 a unit, so a bigger pack is cheaper.
export const PACKS = { 10: 10, 25: 22, 50: 40, 100: 75 };
export const PACK_SIZES = Object.keys(PACKS).map(Number);
