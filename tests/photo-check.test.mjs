import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import process from 'node:process';
import Anthropic from '@anthropic-ai/sdk';
import { buyVerdict, cleanAnswer, inStoreCurrency, photoLimit, NO_LIMIT, soldLikeThis, tidyPrice, PACKS, credits, creditsFor, creditsUsed } from '../app/lib/photoAnswer.js';
import { CATEGORIES, CONDITIONS } from '../app/lib/itemFields.js';
import { ANSWER_SCHEMA, photoReaderOn, readPhotos } from '../app/photo-reader.server.js';
import { getActivePlan } from '../app/billing.server.js';
import { buyPack, meterPrice, storeLimit } from '../app/photo-packs.server.js';
import { ratesFor } from '../app/exchange-rates.server.js';
import { GOOGLE_LIMIT, googleMatch } from '../app/google-photo-match.server.js';
import { costSummary, replyCost, startBill } from '../app/photo-costs.server.js';
import { takePhotoCheck } from '../app/photo-usage.server.js';

const lists = { categories: CATEGORIES, conditions: CONDITIONS };
const RAW = {
  is_item: true, title: 'Kodak Pony 828 film camera', brand: 'Kodak', category: 'Collectibles', type: 'Film camera', size: '', condition: 'Good',
  details: 'A film camera.', tags: ['camera', 'film, vintage'],
  prices_found: [
    { site: 'eBay', url: 'https://www.ebay.com/itm/1?x=2', amount: 16.87, currency: 'USD', sold: true },
    { site: 'Etsy', url: 'https://made-up.example/9', amount: 99, currency: 'USD', sold: false },
  ],
  sure_enough_to_price: true, price_low: 20, price_high: 40, why: 'Same model.', next_photo: '', questions: ['Is it brass?'], check_before_listing: ['Does it work?'], check_before_buying: ['Press the shutter.'],
};

test('a price only counts when its page was in the search results', () => {
  const answer = cleanAnswer(RAW, ['https://ebay.com/itm/1'], lists);
  assert.deepEqual(answer.found.map((entry) => entry.site), ['eBay']);
  assert.deepEqual(answer.price, { low: 20, middle: 30, high: 40 });
  assert.equal(answer.tags, 'camera, film vintage');
});

test('unsure, swapped, missing and unknown answers stay safe', () => {
  assert.equal(cleanAnswer({ ...RAW, sure_enough_to_price: false }, [], lists).price, null);
  assert.equal(cleanAnswer({ ...RAW, price_low: 0, price_high: 0 }, [], lists).price, null);
  assert.deepEqual(cleanAnswer({ ...RAW, price_low: 40, price_high: 20 }, [], lists).price, { low: 20, middle: 30, high: 40 });
  assert.equal(cleanAnswer({ ...RAW, category: 'Spaceships' }, [], lists).item.category, 'Other');
  assert.deepEqual(cleanAnswer({ ...RAW, is_item: false }, [], lists), { isItem: false });
  assert.equal(cleanAnswer(null, [], lists), null);
  assert.equal(cleanAnswer({ ...RAW, prices_found: [{ site: 'x', url: 'javascript:alert(1)', amount: 5, currency: 'USD', sold: false }] }, ['javascript:alert(1)'], lists).found.length, 0);
});

test('prices are rounded the way a shop would', () => {
  assert.deepEqual([0, -3, 1.2, 0.1, 27.43, 143, 'x'].map(tidyPrice), [0, 0, 1, 0.5, 27, 145, 0]);
});

test('worth buying: half the low price or less', () => {
  const price = { low: 20, middle: 25, high: 30 };
  assert.deepEqual(['', '0', '10', '10.01', '19.99', '20'].map((cost) => buyVerdict(price, cost).tone), ['none', 'buy', 'buy', 'maybe', 'maybe', 'skip']);
  assert.equal(buyVerdict(price, '').most, 10);
  assert.equal(buyVerdict({ low: 1 }, '').most, 0.5);
});

test('sold like this needs the same brand and two words in common', () => {
  const items = [
    { status: 'Sold', description: 'Kodak film camera', brand: 'Kodak', price: 30, salePrice: 25 },
    { status: 'Sold', description: 'Canon film camera', brand: 'Canon', price: 90 },
    { status: 'For sale', description: 'Kodak film camera', brand: 'Kodak', price: 70 },
  ];
  assert.deepEqual(soldLikeThis(items, { description: 'Vintage Kodak Pony film camera', brand: 'Kodak' }), { count: 1, low: 25, high: 25 });
  assert.equal(soldLikeThis([], { description: 'x', brand: '' }), null);
});

test('photo reading comes with Growth and Marketplace', () => {
  assert.deepEqual(['FREE', 'TIER1', null].map((plan) => photoLimit(plan)), [0, 0, 0]);
  assert.ok(photoLimit('TIER2') > 0 && photoLimit('MARKETPLACE') > 0);
});

test('every field the schema asks for is required', () => {
  assert.deepEqual(Object.keys(ANSWER_SCHEMA.properties).sort(), [...ANSWER_SCHEMA.required].sort());
});

// A stand-in for the real service, so nothing here costs money.
async function withService(replies, run) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.on('data', (part) => { body += part; });
    request.on('end', () => {
      requests.push({ body: JSON.parse(body), beta: request.headers['anthropic-beta'] });
      const reply = replies[Math.min(requests.length, replies.length) - 1];
      if (reply.status) {
        response.writeHead(reply.status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ type: 'error', error: { type: 'x', message: 'no' } }));
        return;
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (type, data) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
      reply.content.forEach((block, index) => {
        if (block.type === 'text') {
          send('content_block_start', { index, content_block: { type: 'text', text: '' } });
          send('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
        } else send('content_block_start', { index, content_block: block });
        send('content_block_stop', { index });
      });
      send('message_delta', { delta: { stop_reason: reply.stop, stop_sequence: null }, usage: { output_tokens: 5, ...reply.usage } });
      if (reply.cut) { setTimeout(() => response.destroy(), 50); return; }
      send('message_stop', {});
      response.end();
    });
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  try {
    const client = new Anthropic({ apiKey: 'test', baseURL: `http://127.0.0.1:${server.address().port}`, maxRetries: 0 });
    return await run(client, requests);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
const photo = [{ type: 'image/jpeg', data: 'AAAA' }];
const found = { type: 'web_search_tool_result', tool_use_id: 's', content: [{ type: 'web_search_result', url: 'https://www.ebay.com/itm/1', title: 'x', encrypted_content: 'e' }] };
const quiet = async (run) => { const log = console.error; console.error = () => {}; try { return await run(); } finally { console.error = log; } };

test('a paused search carries on, and its results still count', async () => {
  await withService([{ stop: 'pause_turn', content: [found] }, { stop: 'end_turn', content: [{ type: 'text', text: 'Looking.' }, { type: 'text', text: JSON.stringify(RAW) }] }], async (client, requests) => {
    const answer = await readPhotos(photo, { currency: 'CAD', country: 'CA', rates: { USD: 0.69689 } }, { client });
    assert.equal(answer.item.brand, 'Kodak');
    assert.equal(answer.found.length, 1);
    assert.equal(answer.currency, 'CAD');
    assert.equal(requests.length, 2);
    assert.equal(requests[1].body.messages[1].role, 'assistant');
    assert.equal(requests[0].body.tools[0].user_location.country, 'CA');
    assert.match(requests[0].body.messages[0].content[1].text, /CAD/);
    assert.match(requests[0].body.messages[0].content[1].text, /is in Canada\. Today's rates: 1 USD = 1\.435 CAD\./);
    assert.equal(answer.found[0].local, 24);
    assert.match(requests[0].beta, /server-side-fallback/);
  });
});

test('failures give a plain message and say whether anything was read', async () => {
  const cases = [
    [{ status: 500 }, false, /went wrong/],
    [{ status: 429 }, false, /busy/],
    [{ stop: 'refusal', content: [] }, true, /can’t be read/],
    [{ stop: 'max_tokens', content: [{ type: 'text', text: '{"is_' }] }, true, /went wrong/],
    [{ stop: 'end_turn', content: [{ type: 'text', text: 'not json' }] }, true, /went wrong/],
  ];
  for (const [reply, wasRead, message] of cases) {
    await withService([reply], (client) => quiet(() => assert.rejects(readPhotos(photo, {}, { client }), (error) => error.wasRead === wasRead && message.test(error.message))));
  }
});

function fakeDb(credits = 0) {
  const rows = new Map();
  const credit = { left: credits };
  const key = (row) => `${row.shop}|${row.month}`;
  return {
    rows,
    credit,
    photoCredit: {
      async updateMany({ where, data }) {
        if (where.left && !(credit.left > where.left.gt)) return { count: 0 };
        credit.left += data.left.increment || -data.left.decrement;
        return { count: 1 };
      },
    },
    photoUsage: {
      async createMany({ data }) { data.forEach((row) => { if (!rows.has(key(row))) rows.set(key(row), 0); }); },
      async updateMany({ where, data }) {
        const used = rows.get(key(where));
        if (where.used.lt !== undefined ? !(used < where.used.lt) : !(used > where.used.gt)) return { count: 0 };
        rows.set(key(where), used + (data.used.increment || -data.used.decrement));
        return { count: 1 };
      },
    },
  };
}

test('a store stops at its limit, and a failed check is given back', async () => {
  const client = fakeDb();
  const take = () => takePhotoCheck('a', 1, { cost: 0.5, client, month: '2026-12' });
  const first = await take();
  assert.equal((await take()).ok, true);
  assert.deepEqual(await take(), { ok: false, reason: 'store' });
  await first.refund({ wasRead: true });
  assert.equal(client.rows.get('a|2026-12'), 1);
  assert.equal(client.rows.get('*|2026-12'), 2);
  assert.equal((await take()).ok, true);
});

test('all stores together stop at the shared limit', async () => {
  process.env.PHOTO_CHECKS_PER_MONTH = '1';
  try {
    const client = fakeDb();
    assert.equal((await takePhotoCheck('a', 5, { client, month: 'm' })).ok, true);
    assert.deepEqual(await takePhotoCheck('b', 5, { client, month: 'm' }), { ok: false, reason: 'everyone' });
    assert.equal(client.rows.get('b|m'), 0);
  } finally {
    delete process.env.PHOTO_CHECKS_PER_MONTH;
  }
});

test('hidden without a key, and only the test store sees it for now', () => {
  const before = process.env.ANTHROPIC_API_KEY;
  try {
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(photoReaderOn('justinnovate-test.myshopify.com'), false);
    process.env.ANTHROPIC_API_KEY = 'test';
    assert.equal(photoReaderOn('justinnovate-test.myshopify.com'), true);
    assert.equal(photoReaderOn('another-store.myshopify.com'), false);
  } finally {
    if (before === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = before;
  }
});

test("the owner's store has no limit and doesn't use up the shared one", async () => {
  assert.equal(photoLimit(null, 'justinnovate-test.myshopify.com'), NO_LIMIT);
  assert.equal(photoLimit('TIER2', 'another-store.myshopify.com'), 5);
  process.env.PHOTO_CHECKS_PER_MONTH = '0';
  try {
    const client = fakeDb();
    const check = await takePhotoCheck('mine', NO_LIMIT, { client, month: 'm', shared: false });
    assert.equal(check.ok, true);
    await check.refund({ wasRead: false });
    assert.equal(client.rows.has('*|m'), false);
    assert.equal(client.rows.get('mine|m'), 0);
  } finally {
    delete process.env.PHOTO_CHECKS_PER_MONTH;
  }
});

test('bought checks are used after the free ones, and come back if a reading fails', async () => {
  const client = fakeDb(2);
  const take = () => takePhotoCheck('a', 0.5, { client, month: 'm', cost: 0.5 });
  assert.equal((await take()).ok, true);
  assert.equal(client.credit.left, 2);
  const bought = await take();
  assert.equal(client.credit.left, 1);
  await bought.refund({ wasRead: true });
  assert.equal(client.credit.left, 2);
  assert.equal(client.rows.get('*|m'), 1);
  await take();
  await take();
  assert.deepEqual(await take(), { ok: false, reason: 'store' });
});

test('a store that paid is not stopped by the shared limit', async () => {
  process.env.PHOTO_CHECKS_PER_MONTH = '0';
  try {
    const client = fakeDb(2);
    assert.equal((await takePhotoCheck('a', 10, { client, month: 'm' })).ok, true);
    assert.deepEqual(await takePhotoCheck('a', 10, { client, month: 'm' }), { ok: false, reason: 'everyone' });
    assert.equal(client.rows.get('a|m'), 0);
  } finally {
    delete process.env.PHOTO_CHECKS_PER_MONTH;
  }
});

test('extra checks only sell at one plain price from the plan', () => {
  const meter = (tiers, more = {}) => [{ price: { __typename: 'FlatRatePrice', amount: '29' } }, { price: { __typename: 'TieredPrice', currency: 'USD', active: true, tiers, ...more } }];
  const plain = [{ upTo: null, amountPerUnit: '0.5', amount: '0.0' }];
  assert.equal(meterPrice(meter(plain)), 0.5);
  assert.equal(meterPrice(meter([{ upTo: null, amountPerUnit: '0.0', amount: null }])), 0);
  assert.equal(meterPrice(meter([...plain, ...plain])), null);
  assert.equal(meterPrice(meter([{ upTo: null, amountPerUnit: null, amount: '5' }])), null);
  assert.equal(meterPrice(meter(plain, { currency: 'CAD' })), null);
  assert.equal(meterPrice([{ price: { __typename: 'FlatRatePrice', amount: '29' } }]), null);
  assert.equal(meterPrice(undefined), null);
});

test("the owner's store acts like a customer's only while it's on the test plan", async () => {
  const on = (name) => ({ graphql: async () => Response.json({ data: { currentAppInstallation: { activeSubscriptions: [{ id: '1', name, status: 'ACTIVE' }] } } }) });
  assert.equal(await storeLimit(on('Shopify Test'), 'justinnovate-test.myshopify.com'), 10);
  assert.equal(await getActivePlan(on('Test plan')), 'MARKETPLACE');
  assert.equal(await storeLimit(on('Test plan'), 'justinnovate-test.myshopify.com'), 10);
  assert.equal(await storeLimit(on('Beta Tester'), 'justinnovate-test.myshopify.com'), NO_LIMIT);
  assert.equal(await storeLimit(on('Growth'), 'growth-store.myshopify.com'), 5);
  assert.equal(await storeLimit(on('Free'), 'free-store.myshopify.com'), 0);
});

const near = (actual, wanted) => assert.ok(Math.abs(actual - wanted) < 1e-9, `${actual} is not ${wanted}`);

test('what a reply cost follows the price list', () => {
  const model = 'claude-opus-5-6';
  near(replyCost({ model, usage: { input_tokens: 10000, output_tokens: 2000, server_tool_use: { web_search_requests: 3 } } }), 0.04 + 0.04 + 0.03);
  near(replyCost({ model, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 1e6 } }), 0.2 + 5);
  near(replyCost({ model, usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } } }), 8);
  near(replyCost({ model, usage: { input_tokens: 1e6, output_tokens: 0, inference_geo: 'us' } }), 4.4);
  // Turns of one search are already in the totals; a fallback's tries are not.
  near(replyCost({ model, usage: { input_tokens: 1e6, output_tokens: 0, iterations: [{ type: 'message', model, input_tokens: 5e5, output_tokens: 0 }, { type: 'message', model, input_tokens: 5e5, output_tokens: 0 }] } }), 4);
  near(replyCost({ model: 'claude-opus-4-8', usage: { input_tokens: 1e6, output_tokens: 0, iterations: [{ type: 'message', model, input_tokens: 1e6, output_tokens: 0 }, { type: 'fallback_message', model: 'claude-opus-4-8', input_tokens: 1e6, output_tokens: 0 }] } }), 9);
  assert.equal(replyCost({ model }), 0);
});

test('a check saves one cost for all its replies, even when it fails', async () => {
  const saved = [];
  const client = { photoCost: { async create({ data }) { saved.push(data); } } };
  const run = async (replies, fails) => {
    const bill = startBill({ shop: 'a', photos: 1 }, { client });
    await withService(replies, (service) => {
      const reading = readPhotos(photo, {}, { client: service, onReply: bill.add });
      return fails ? quiet(() => assert.rejects(reading)) : reading;
    });
    await bill.save();
    return saved.pop();
  };
  const usage = { input_tokens: 10000, output_tokens: 1000, server_tool_use: { web_search_requests: 1 } };
  const done = { stop: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify(RAW) }] };
  assert.deepEqual(await run([{ stop: 'pause_turn', usage, content: [found] }, done]), { shop: 'a', photos: 1, model: 'claude-opus-5-6', searches: 2, finished: true, cost: 1400 });
  assert.equal((await run([{ ...done, content: [{ type: 'text', text: 'not json' }] }], true)).cost, 700);
  assert.deepEqual(await run([{ ...done, cut: true }], true), { shop: 'a', photos: 1, model: 'claude-opus-5-6', searches: 1, finished: false, cost: 700 });
  assert.equal(await run([{ status: 500 }], true), undefined);
});

test('a cost that will not save never breaks the check', async () => {
  const bill = startBill({ shop: 'a', photos: 1 }, { client: { photoCost: { async create() { throw new Error('down'); } } } });
  bill.add({ model: 'claude-opus-5-6', usage: { input_tokens: 1, output_tokens: 1 } });
  await quiet(() => bill.save());
});

test('costs add up when there are none yet', async () => {
  const none = { _count: { _all: 0 }, _avg: { cost: null }, _min: { cost: null }, _max: { cost: null } };
  const client = { photoCost: { aggregate: async () => none, count: async () => 0, findFirst: async () => null, groupBy: async () => [] } };
  const costs = await costSummary({ client });
  assert.deepEqual([costs.checks, costs.average, costs.last, costs.month], [0, 0, null, { cost: 0, checks: 0, stores: [] }]);
});

test('found prices are shown in the store currency', () => {
  const entry = (amount, currency) => ({ site: 'x', amount, currency });
  const found = inStoreCurrency([entry(240, 'USD'), entry(395, 'GBP'), entry(150.5, 'CAD'), entry(10, 'XYZ'), entry(0.2, 'USD')], 'CAD', { USD: 0.69689, GBP: 0.54525 });
  assert.deepEqual(found.map((one) => one.local), [344, 724, 150.5, undefined, 1]);
  assert.deepEqual(found.map((one) => one.converted), [true, true, undefined, undefined, true]);
  assert.equal(inStoreCurrency([entry(5, 'USD')], 'CAD')[0].local, undefined);
});

test('exchange rates are kept, and a failure falls back to the last ones', async () => {
  let calls = 0;
  const good = async () => { calls += 1; return Response.json({ rates: { USD: 0.7 } }); };
  const bad = async () => { throw new Error('down'); };
  await quiet(async () => {
    assert.deepEqual(await ratesFor('CAD', { get: bad, now: 0 }), {});
    assert.deepEqual(await ratesFor('CAD', { get: good, now: 0 }), { USD: 0.7 });
    assert.deepEqual(await ratesFor('CAD', { get: good, now: 1000 }), { USD: 0.7 });
    assert.equal(calls, 1);
    assert.deepEqual(await ratesFor('CAD', { get: bad, now: 9e9 }), { USD: 0.7 });
  });
});

const GOOGLE_REPLY = { responses: [{ webDetection: {
  bestGuessLabels: [{ label: 'keurig k elite' }],
  webEntities: [{ description: 'Keurig' }, { score: 0.2 }],
  pagesWithMatchingImages: [{ url: 'https://x.example', pageTitle: '<b>Keurig</b> K-Elite\nCoffee Maker' }],
} }] };
async function withGoogle(run) {
  process.env.GOOGLE_VISION_KEY = 'test';
  try { return await run(); } finally { delete process.env.GOOGLE_VISION_KEY; }
}

test('Google is skipped without a key', async () => {
  assert.equal(await googleMatch(photo[0], { client: fakeDb(), get: () => assert.fail('asked') }), null);
});

test('Google matches are tidied, and stop before the free photos run out', async () => {
  await withGoogle(async () => {
    const client = fakeDb();
    const sent = [];
    const get = async (url, options) => { sent.push([url, options]); return Response.json(GOOGLE_REPLY); };
    assert.deepEqual(await googleMatch(photo[0], { client, get, month: 'm' }), { guesses: ['keurig k elite'], names: ['Keurig'], pages: ['Keurig K-Elite Coffee Maker (x.example)'] });
    assert.equal(sent[0][0].includes('test'), false);
    assert.equal(JSON.parse(sent[0][1].body).requests[0].image.content, 'AAAA');
    client.rows.set('*google|m', GOOGLE_LIMIT);
    assert.equal(await googleMatch(photo[0], { client, get, month: 'm' }), null);
    assert.equal(sent.length, 1);
  });
});

test('trouble at Google never stops a check', async () => {
  await withGoogle(() => quiet(async () => {
    const ways = [async () => { throw new Error('down'); }, async () => Response.json({ error: { message: 'no' } }, { status: 403 }), async () => Response.json({ responses: [{ error: { message: 'bad' } }] }), async () => Response.json({ responses: [{}] })];
    for (const get of ways) assert.equal(await googleMatch(photo[0], { client: fakeDb(), get, month: 'm' }), null);
  }));
});

test('what Google found is passed on as a clue, and descriptions keep their lines', async () => {
  const details = 'A coffee maker.\n\n\n\n\u2022 Five cup sizes\n\u2022 Iced button';
  await withService([{ stop: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...RAW, details }) }] }], async (client, requests) => {
    const answer = await readPhotos(photo, { google: { guesses: ['keurig k elite'], names: [], pages: ['Keurig'] } }, { client });
    assert.match(requests[0].body.messages[0].content[1].text, /Best guess: keurig k elite\nPages showing/);
    assert.equal(answer.text, 'A coffee maker.\n\n\u2022 Five cup sizes\n\u2022 Iced button');
  });
});

test('new or used is passed on, and new items get a new condition', async () => {
  const done = { stop: 'end_turn', content: [{ type: 'text', text: JSON.stringify(RAW) }] };
  await withService([done], async (client, requests) => {
    const used = await readPhotos(photo, {}, { client });
    const fresh = await readPhotos(photo, { state: 'new' }, { client });
    assert.deepEqual([used.isNew, used.item.condition, fresh.isNew, fresh.item.condition], [false, 'Good', true, 'New without tags']);
    assert.match(requests[0].body.messages[0].content[1].text, /It is used\./);
    assert.match(requests[1].body.messages[0].content[1].text, /It is new and unused\./);
  });
});

test('the cheaper models are asked the way each one allows', async () => {
  const done = { stop: 'end_turn', content: [{ type: 'text', text: JSON.stringify(RAW) }] };
  await withService([done], async (client, requests) => {
    for (const reader of ['best', 'cheaper', 'cheapest', 'made-up']) await readPhotos(photo, { reader }, { client });
    assert.deepEqual(requests.map((request) => [request.body.model, request.body.fallbacks]), [['claude-opus-5-6', 'default'], ['claude-sonnet-5-6', 'default'], ['claude-haiku-5-5', undefined], ['claude-opus-5-6', 'default']]);
  });
});

test('Haiku is priced by how long each turn was', () => {
  const model = 'claude-haiku-5-5';
  const turn = (input_tokens) => ({ type: 'message', model, input_tokens, output_tokens: 0 });
  near(replyCost({ model, usage: { input_tokens: 1e5, output_tokens: 1e4 } }), 0.01 + 0.005);
  near(replyCost({ model, usage: { input_tokens: 1.6e5, output_tokens: 0, iterations: [turn(8e4), turn(8e4)] } }), 0.016);
  near(replyCost({ model, usage: { input_tokens: 2e5, output_tokens: 0, iterations: [turn(2e5)] } }), 0.1);
});

test('with a price already, none is looked up or passed on', async () => {
  await withService([{ stop: 'end_turn', content: [{ type: 'text', text: JSON.stringify(RAW) }] }], async (client, requests) => {
    const answer = await readPhotos(photo, { state: 'priced' }, { client });
    assert.deepEqual([answer.noPrice, answer.price, answer.found, answer.why], [true, null, [], '']);
    assert.equal(requests[0].body.tools[0].max_uses, 1);
    assert.match(requests[0].body.messages[0].content[1].text, /already has a price/);
  });
});

test('the same item comes before lookalikes, and unmarked ones count as lookalikes', () => {
  const entry = (n, same) => ({ site: `Shop ${n}`, url: `https://shop.example/${n}`, amount: n, currency: 'CAD', sold: false, same });
  const answer = cleanAnswer({ ...RAW, prices_found: [entry(1, false), entry(2, undefined), entry(3, true)] }, [1, 2, 3].map((n) => `https://shop.example/${n}`), lists);
  assert.deepEqual(answer.found.map(({ amount, same }) => [amount, same]), [[3, true], [1, false], [2, false]]);
});

test('searches run one at a time, and a failed one is logged without ending the check', async () => {
  const failed = { type: 'web_search_tool_result', tool_use_id: 's', content: { type: 'web_search_tool_result_error', error_code: 'max_uses_exceeded' } };
  const logged = [];
  const log = console.error;
  console.error = (...parts) => logged.push(parts.join(' '));
  try {
    await withService([{ stop: 'end_turn', content: [found, failed, { type: 'text', text: JSON.stringify(RAW) }] }], async (client, requests) => {
      const answer = await readPhotos(photo, {}, { client });
      assert.equal(answer.found.length, 1);
      assert.deepEqual(requests[0].body.tools[0].allowed_callers, ['direct']);
      assert.match(requests[0].body.messages[0].content[1].text, /up to 3 times, one search at a time/);
    });
  } finally { console.error = log; }
  assert.deepEqual(logged, ['Photo search failed: claude-opus-5-6 max_uses_exceeded']);
});

test('just writing a listing is half a credit, and one photo can use free and bought credits', async () => {
  const client = fakeDb(3);
  const take = (state) => takePhotoCheck('a', 1.5, { client, month: 'm', cost: creditsFor(state) });
  assert.equal((await take('used')).ok, true);
  assert.equal(client.rows.get('a|m'), 2);
  const both = await take('new');
  assert.equal(client.rows.get('a|m'), 3);
  assert.equal(client.credit.left, 2);
  await both.refund({ wasRead: true, amount: 0.5 });
  assert.deepEqual([client.credit.left, client.rows.get('a|m')], [3, 3]);
  await both.refund({ wasRead: true, amount: 0.5 });
  assert.deepEqual([client.credit.left, client.rows.get('a|m')], [3, 2]);
  await take('priced');
  await take('used');
  assert.deepEqual([client.credit.left, client.rows.get('a|m')], [1, 3]);
  assert.deepEqual(await take('used'), { ok: false, reason: 'store' });
  assert.deepEqual([client.credit.left, client.rows.get('a|m')], [1, 3]);
  assert.equal((await take('priced')).ok, true);
  assert.equal(client.credit.left, 0);
});

test('a photo too dear for what is left changes nothing', async () => {
  const client = fakeDb();
  assert.deepEqual(await takePhotoCheck('a', 0.5, { client, month: 'm' }), { ok: false, reason: 'store' });
  assert.deepEqual([client.rows.get('a|m'), client.rows.get('*|m')], [0, 0]);
});

test('stores only pay for what they got', () => {
  const answer = { isItem: true, price: { low: 1 } };
  assert.equal(creditsUsed('used', answer), 1);
  assert.equal(creditsUsed('priced', { isItem: true, price: null }), 0.5);
  assert.equal(creditsUsed('new', { isItem: true, price: null }), 0.5);
  assert.equal(creditsUsed('used', { isItem: false }), 0);
  assert.deepEqual([0, 0.5, 1, 1.5, 5].map(credits), ['0 credits', '½ credit', '1 credit', '1½ credits', '5 credits']);
  assert.deepEqual([photoLimit('TIER2', 's'), photoLimit('MARKETPLACE', 's')], [5, 10]);
});

test('every bigger pack costs less for each credit', () => {
  const each = Object.entries(PACKS).map(([count, price]) => price / count);
  assert.equal(each[0], 1);
  assert.ok(each.every((price, i) => i === 0 || price < each[i - 1]));
});

test('a pack bills its price and adds its credits, once', async () => {
  const packs = new Map();
  const credit = { left: 0 };
  const client = {
    photoPack: {
      findUnique: async ({ where }) => packs.get(where.id) || null,
      aggregate: async () => ({ _sum: { checks: 0 } }),
      createMany: async ({ data }) => data.forEach((row) => packs.set(row.id, { ...row, status: 'sending', createdAt: new Date(0) })),
      async updateMany({ where, data }) {
        const pack = packs.get(where.id);
        if (pack.status !== where.status) return { count: 0 };
        packs.set(where.id, { ...pack, ...data });
        return { count: 1 };
      },
    },
    photoCredit: { upsert: async ({ update }) => { credit.left += update.left.increment; } },
    $transaction: (work) => work(client),
  };
  const real = global.fetch;
  const billed = [];
  global.fetch = async (url, { body }) => {
    if (String(url).includes('access_token')) return Response.json({ access_token: 't' });
    billed.push(JSON.parse(body).attributes.value);
    return new Response('', { status: 202 });
  };
  try {
    const order = { id: 'one', shop: 'a', shopId: 'gid://shopify/Shop/1', credits: 25 };
    assert.equal(await buyPack(order, { client }), 'done');
    assert.equal(await buyPack(order, { client }), 'done');
  } finally { global.fetch = real; }
  assert.deepEqual(billed, [22]);
  assert.equal(credit.left, 50);
  await assert.rejects(buyPack({ id: 'two', shop: 'a', shopId: 'x', credits: 7 }, { client }));
});

test('what the person says is passed on, and a second look builds on the first', async () => {
  await withService([{ stop: 'end_turn', content: [{ type: 'text', text: JSON.stringify(RAW) }] }], async (client, requests) => {
    const words = (n) => requests[n].body.messages[0].content[1].text;
    const plain = await readPhotos(photo, {}, { client });
    assert.deepEqual([plain.questions, plain.found], [['Is it brass?'], []]);
    assert.doesNotMatch(words(0), /says about it|checked this item before/);
    const before = { ...plain, found: [{ site: 'eBay', url: 'https://www.ebay.com/itm/1', amount: 16.87, currency: 'USD', same: true }] };
    const again = await readPhotos(photo, { details: 'A magnet does not stick', before }, { client });
    assert.match(words(1), /says about it: A magnet does not stick/);
    assert.match(words(1), /checked this item before[\s\S]*20 to 40 USD[\s\S]*eBay 16\.87 USD \(same item\)/);
    assert.equal(requests[1].body.tools[0].max_uses, 2);
    assert.equal(again.found.length, 1);
    assert.deepEqual(requests[1].body.cache_control, { type: 'ephemeral' });
  });
});
