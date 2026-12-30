import test from 'node:test';
import assert from 'node:assert/strict';
import { changeCheck, cleanDetails, cleanPhotos, findCheck, listChecks, removeCheck, saveCheck } from '../app/saved-checks.server.js';

function fakeDb() {
  const rows = [];
  const match = (where) => rows.filter((row) => Object.entries(where).every(([key, value]) => row[key] === value));
  return {
    rows,
    savedCheck: {
      async create({ data }) { const row = { id: `c${rows.length + 1}`, photos: [], asking: null, ...data }; rows.push(row); return row; },
      async updateMany({ where, data }) { const hit = match(where); hit.forEach((row) => Object.assign(row, data)); return { count: hit.length }; },
      async findFirst({ where }) { return match(where)[0] || null; },
      async findMany({ where }) { return match(where); },
      async deleteMany({ where }) { match(where).forEach((row) => rows.splice(rows.indexOf(row), 1)); },
    },
  };
}
const photo = { id: 'gid://shopify/MediaImage/1', url: 'https://cdn.shopify.com/s/files/a.jpg' };

test('checking again replaces the saved check, and stores never reach each other', async () => {
  const client = fakeDb();
  const id = await saveCheck('a', { answer: { n: 1 }, state: 'used', details: '' }, { client });
  assert.equal(await saveCheck('a', { id, answer: { n: 2 }, state: 'used', details: 'brass' }, { client }), id);
  assert.deepEqual([client.rows.length, client.rows[0].answer.n, client.rows[0].details], [1, 2, 'brass']);
  assert.equal(await findCheck('b', id, { client }), null);
  assert.equal(await changeCheck('b', id, { asking: 5 }, { client }), false);
  await removeCheck('b', id, { client });
  assert.equal((await listChecks('a', { client })).length, 1);
  assert.notEqual(await saveCheck('b', { id, answer: { n: 3 }, state: 'used', details: '' }, { client }), id);
  await removeCheck('a', id, { client });
  assert.equal((await listChecks('a', { client })).length, 0);
});

test('only Shopify photos and sensible amounts are saved', async () => {
  const client = fakeDb();
  const id = await saveCheck('a', { answer: {}, state: 'used', details: '' }, { client });
  assert.deepEqual(cleanPhotos([photo, { id: photo.id, url: 'https://evil.example/a.jpg' }, { id: 'x', url: photo.url }, null]), [photo]);
  assert.equal(await changeCheck('a', id, { photos: [photo] }, { client }), true);
  assert.equal(await changeCheck('a', id, { asking: '40.50' }, { client }), true);
  assert.deepEqual([client.rows[0].photos, client.rows[0].asking], [[photo], 40.5]);
  for (const change of [{ asking: -1 }, { asking: 'x' }, { shop: 'b' }]) assert.equal(await changeCheck('a', id, change, { client }), false);
  await changeCheck('a', id, { asking: '' }, { client });
  assert.equal(client.rows[0].asking, null);
  assert.equal(cleanDetails(`  not\n magnetic ${'x'.repeat(900)}`).length, 600);
});

test('a check that will not save still gives its answer', async () => {
  const log = console.error; console.error = () => {};
  try {
    assert.equal(await saveCheck('a', { answer: {}, state: 'used', details: '' }, { client: { savedCheck: { async create() { throw new Error('down'); } } } }), '');
  } finally { console.error = log; }
});
