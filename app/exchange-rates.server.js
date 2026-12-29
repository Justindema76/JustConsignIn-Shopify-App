// Today's exchange rates from the European Central Bank, by way of the free
// frankfurter.dev service. Nothing about the store is sent, only its currency.
const HOURS_12 = 12 * 60 * 60 * 1000;
const kept = new Map();

// { USD: 0.697, GBP: 0.545 }: what one of `base` buys. Empty when the rates
// can't be had, and then prices stay in the currency they were found in.
export async function ratesFor(base, { get = fetch, now = Date.now() } = {}) {
  const last = kept.get(base);
  if (last && now - last.at < HOURS_12) return last.rates;
  try {
    const response = await get(`https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(base)}`, { signal: AbortSignal.timeout(4000) });
    const { rates } = await response.json();
    if (!response.ok || !rates) throw new Error(`status ${response.status}`);
    kept.set(base, { rates, at: now });
    return rates;
  } catch (error) {
    console.error('Exchange rates not loaded', error?.message);
    return last?.rates || {};
  }
}
