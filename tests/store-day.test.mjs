import test from 'node:test';
import assert from 'node:assert/strict';
import { onStoreTime, storeToday } from '../app/store-day.server.js';

const admin = (zone) => ({ graphql: async () => ({ json: async () => ({ data: { shop: { ianaTimezone: zone } } }) }) });
const evening = new Date('2026-12-31T01:44:00Z'); // 8:44pm on the 30th in Toronto

test('an evening in Ontario is still today, and two stores never mix', async () => {
  const later = () => new Promise((done) => setTimeout(() => done(storeToday(evening)), 5));
  assert.deepEqual(await Promise.all([
    onStoreTime(admin('America/Toronto'), 'a.myshopify.com', later),
    onStoreTime(admin('Australia/Sydney'), 'b.myshopify.com', later),
  ]), ['2026-12-30', '2026-12-31']);
});

test('without a time zone it falls back to the server date', async () => {
  const broken = { graphql: async () => { throw new Error('no'); } };
  assert.equal(await onStoreTime(broken, 'c.myshopify.com', async () => storeToday(evening)), '2026-12-31');
});
