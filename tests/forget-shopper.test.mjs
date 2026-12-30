import test from 'node:test';
import assert from 'node:assert/strict';
import { forgetShopper } from '../app/forget-shopper.server.js';

const record = (id, values) => ({ id, fields: Object.entries(values).map(([key, value]) => ({ key, value })) });

// A pretend store, one record to a page. Types left out were never set up.
function store(records) {
  return {
    async graphql(query, { variables }) {
      let data;
      if (query.includes('metaobjectDefinitionByType(')) data = { metaobjectDefinitionByType: records[variables.type] ? { id: 'd' } : null };
      else if (query.includes('metaobjectDelete(')) {
        for (const list of Object.values(records)) {
          const at = list.findIndex((entry) => entry.id === variables.id);
          if (at >= 0) list.splice(at, 1);
        }
        data = { metaobjectDelete: { deletedId: variables.id, userErrors: [] } };
      } else if (query.includes('metaobjectUpdate(')) {
        const target = Object.values(records).flat().find((entry) => entry.id === variables.id);
        for (const { key, value } of variables.metaobject.fields) {
          const field = target.fields.find((entry) => entry.key === key);
          if (field) field.value = value; else target.fields.push({ key, value });
        }
        data = { metaobjectUpdate: { userErrors: [] } };
      } else {
        const list = records[variables.type] || [];
        const start = Number(variables.after || 0);
        const page = { nodes: list.slice(start, start + 1), pageInfo: { hasNextPage: start + 1 < list.length, endCursor: String(start + 1) } };
        data = { shop: { name: 'Shop' }, metaobjects: page, records: page };
      }
      return { json: async () => ({ data }) };
    },
  };
}

test('erasing a shopper clears only their details and keeps the store\'s numbers', async () => {
  const records = {
    jci_watchlist: [record('w1', { customer_id: '8' }), record('w2', { customer_id: '7' })],
    jci_offer: [
      record('o1', { customer_id: '8', email: 'other@shop.test', name: 'Other', status: 'pending' }),
      record('o2', { customer_id: '7', email: 'gone@shop.test', name: 'Gone', note: 'my note', amount: '40', status: 'pending' }),
      record('o3', { customer_id: '7', email: 'gone@shop.test', name: 'Gone', amount: '55', status: 'accepted' }),
    ],
    jci_question: [record('q1', { customer_id: '7', name: 'Gone', question: 'Is it mine?', answer: 'Yes', public: 'yes' })],
  };
  const value = (type, id, key) => records[type].find((entry) => entry.id === id).fields.find((field) => field.key === key)?.value;

  assert.equal(await forgetShopper(store(records), 7), 4);
  assert.deepEqual(records.jci_watchlist.map((entry) => entry.id), ['w1']);
  const left = JSON.stringify(records);
  for (const word of ['gone@shop.test', 'Gone', 'my note', 'Is it mine?']) assert.ok(!left.includes(word), word);
  assert.equal(value('jci_offer', 'o2', 'amount'), '40');
  assert.equal(value('jci_offer', 'o2', 'status'), 'declined');
  assert.equal(value('jci_offer', 'o3', 'status'), 'accepted');
  assert.equal(value('jci_offer', 'o1', 'email'), 'other@shop.test');
  assert.equal(value('jci_question', 'q1', 'public'), 'no');
});

test('a store without offers, and a missing shopper, are fine', async () => {
  assert.equal(await forgetShopper(store({}), 7), 0);
  assert.equal(await forgetShopper(store({}), undefined), 0);
});
