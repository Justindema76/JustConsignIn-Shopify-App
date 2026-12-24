import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptInvite, forgetCustomer, inviteMatches, loginRoles, newInvite, portalState, portalView, stageOf } from '../app/consignor-portal.server.js';
import { consignorDetails, parseConsignorDetails } from '../app/lib/recordDetails.js';
import { qrGrid } from '../app/lib/qr.js';
import { pickDashboard } from '../app/lib/dashboardPage.js';

const record = (id, values) => ({ id, handle: id, fields: Object.entries(values).map(([key, jsonValue]) => ({ key, jsonValue })) });

// A pretend store, two records to a page.
function store(consignors, items = []) {
  const all = { consignor: consignors, consignment_item: items };
  return {
    async graphql(query, { variables }) {
      let data;
      if (query.includes('metaobjectUpdate(')) {
        const target = consignors.find((entry) => entry.id === variables.id);
        target.fields.find((entry) => entry.key === 'notes').jsonValue = variables.metaobject.fields[0].value;
        data = { metaobjectUpdate: { userErrors: [] } };
      } else if (query.includes('nodes(ids')) data = { nodes: [] };
      else {
        const start = Number(variables.after || 0);
        const nodes = all[variables.type];
        data = {
          shop: { name: 'Shop', currencyCode: 'CAD', ianaTimezone: 'America/Toronto' },
          records: { nodes: nodes.slice(start, start + 2), pageInfo: { hasNextPage: start + 2 < nodes.length, endCursor: String(start + 2) } },
        };
      }
      return { json: async () => ({ data }) };
    },
  };
}
const person = (id, details = {}) => record(id, { first_name: id, commission_pct: 50, notes: consignorDetails({ notes: 'private note', ...details }) });

test('a private link connects one login, once, and only shows that person\'s items', async () => {
  const invite = newInvite();
  const people = [person('ann'), person('bob'), person('sam', { portalInvite: invite.saved })];
  const items = ['ann', 'bob', 'sam', 'sam'].map((who, i) => record(`i${i}`, { consignor: who, description: `${who}-${i}`, price: 40, status: 'Available' }));
  const admin = store(people, items);
  assert.equal((await portalState(admin, '7', 'wrong')).invite.ok, false);
  await assert.rejects(acceptInvite(admin, '', invite.token), /sign in/i);
  await assert.rejects(acceptInvite(admin, '7', 'wrong'), /no longer works/);
  await acceptInvite(admin, '7', invite.token);
  await assert.rejects(acceptInvite(admin, '8', invite.token), /no longer works/);

  const mine = await portalState(admin, '7');
  assert.deepEqual(mine.items.map((item) => item.title), ['sam-2', 'sam-3']);
  assert.ok(!JSON.stringify(mine).includes('private note'));
  assert.equal((await portalState(admin, '8')).connected, false);
  // customerId would make them an online seller in the app.
  assert.equal(parseConsignorDetails(people[2].fields.find((entry) => entry.key === 'notes').jsonValue).customerId, '');

  assert.equal(await forgetCustomer(admin, 7), 1);
  assert.equal((await portalState(admin, '7')).connected, false);
});

test('a private link runs out', () => {
  const invite = newInvite(Date.now() - 15 * 24 * 60 * 60 * 1000);
  assert.equal(inviteMatches({ portalInvite: invite.saved }, invite.token), false);
});

test('the totals match the app', () => {
  const item = (values) => ({ title: 'x', price: 100, commissionPct: 50, status: 'Available', dateReceived: '2026-11-01', payoutAmount: 0, payoutTotal: 0, ...values });
  const view = portalView({ firstName: 'Sam', commissionPct: 50, details: {} }, [
    item({ expiryDate: '2026-12-30', consignmentTerm: '60' }),
    item({ status: 'Sold', dateSold: '2026-12-20', salePrice: 80 }),
    item({ status: 'Sold', dateSold: '2026-11-20', paidOut: true, payoutId: 'P1', payoutDate: '2026-12-01', payoutMethod: 'Cash', payoutAmount: 50, payoutTotal: 45, payoutAdjustment: -5 }),
    item({ status: 'Returned', expiryDate: '2026-11-30' }),
  ], '2026-12-23');
  assert.deepEqual([view.owed, view.paid, view.ifAllSell], [40, 45, 50]);
  assert.deepEqual(view.items.map((entry) => [entry.stage, entry.share, entry.daysLeft]), [['sale', 50, 7], ['sold', 40, null], ['paid', 50, null], ['returned', null, null]]);
  assert.deepEqual([view.payouts[0].total, view.agreement.term, view.agreement.paidBy], [45, '60', 'Cash']);
});

test('QR codes are the right size for the link', () => {
  assert.equal(qrGrid('https://a.ca').length, 21);
  assert.equal(qrGrid('x'.repeat(213)).length, 57);
  assert.throws(() => qrGrid('x'.repeat(214)), /too long/);
});

test('My dashboard opens the right page for each person', () => {
  const pick = (who) => { const { page, tabs } = pickDashboard(who); return `${page}${tabs ? ' +tabs' : ''}`; };
  assert.equal(pick({ consignor: true }), 'store');
  assert.equal(pick({ consignor: true, sellingOpen: true }), 'store +tabs');
  assert.equal(pick({ seller: true, sellingOpen: true }), 'online');
  assert.equal(pick({ seller: true, consignor: true, sellingOpen: true }), 'online +tabs');
  assert.equal(pick({ seller: true, consignor: true, sellingOpen: true, asked: 'store' }), 'store +tabs');
  assert.equal(pick({ sellingOpen: true }), 'online');
  assert.equal(pick({}), 'store');
});

test('a login\'s roles come from the store\'s records', async () => {
  const admin = store([person('ann', { customerId: '5' }), person('bob', { portalCustomerId: '6' }), person('cy', { portalCustomerId: '5' })]);
  assert.deepEqual(await loginRoles(admin, '5', false), { consignor: true, seller: true, sellingOpen: false });
  assert.deepEqual(await loginRoles(admin, '6', false), { consignor: true, seller: false, sellingOpen: false });
  assert.deepEqual(await loginRoles(admin, '', true), { consignor: false, seller: false, sellingOpen: false });
});

test('a Draft item is only "not out yet" while its Shopify product is not live', () => {
  assert.equal(stageOf({ status: 'Draft' }), 'sale');
  assert.equal(stageOf({ status: 'Draft', productStatus: 'DRAFT' }), 'ready');
  assert.equal(stageOf({ status: 'Draft', productStatus: 'ACTIVE' }), 'sale');
});
