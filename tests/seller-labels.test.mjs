import test from 'node:test';
import assert from 'node:assert/strict';
import { itemEarnings, labelCostOf } from '../app/lib/earnings.js';
import { countryCodeOf, labelPackage, provinceCodeOf, sellerOrigin } from '../app/seller-orders.server.js';

test('a label cost already charged to the seller comes off', () => {
  assert.equal(itemEarnings({ salePrice: 520, commissionPct: 75 }), 390);
  assert.equal(itemEarnings({ salePrice: 520, commissionPct: 75, labelCost: 14.25 }), 375.75);
  assert.equal(itemEarnings({ salePrice: 100 }, 50), 50);
  assert.equal(labelCostOf({ details: { shipment: { labelCost: 9.5, labelPaidBy: 'seller' } } }), 9.5);
  assert.equal(labelCostOf({ details: { shipment: { labelCost: 9.5 } } }), 0);
  assert.equal(labelCostOf({}), 0);
});

test('seller address turns into a label origin', () => {
  const seller = {
    firstName: 'Nora', lastName: 'Whitfield', phone: '(905) 555-0142',
    details: { address: '12 King St', city: 'Hamilton', province: 'Ontario', postalCode: 'l8p 1a1', country: 'Canada' },
  };
  const { origin, problem } = sellerOrigin(seller);
  assert.equal(problem, undefined);
  assert.equal(origin.provinceCode, 'ON');
  assert.equal(origin.countryCode, 'CA');
  assert.equal(origin.zip, 'L8P 1A1');
  assert.match(sellerOrigin({ ...seller, phone: '' }).problem, /phone/);
  assert.match(sellerOrigin({ ...seller, details: { ...seller.details, address: '' } }).problem, /address/);
  assert.equal(
    sellerOrigin({ firstName: 'Priya', details: { city: 'Ottawa', province: 'ON', country: 'Canada' } }).problem,
    "The seller's street address, postal code and phone number are missing. Add them on their consignor page.",
  );
  assert.equal(countryCodeOf('USA'), 'US');
  assert.equal(provinceCodeOf('New York', 'US'), 'NY');
  assert.equal(provinceCodeOf('bc', 'CA'), 'BC');
});

test('the packed box becomes the label package', () => {
  const box = labelPackage({ type: 'small', lengthCm: 25, widthCm: 20, heightCm: 10, weightG: 900 });
  assert.equal(box.totalWeight.value, 900);
  assert.equal(box.packageInfo.customPackage.dimensions.unit, 'CENTIMETERS');
  assert.equal(box.packageInfo.customPackage.type, 'BOX');
  assert.match(labelPackage({}).problem, /package size/);
});


test('label comes off the seller only when the store has sellers pay', () => {
  const sold = { salePrice: 100, commissionPct: 75 };
  assert.equal(itemEarnings({ ...sold, details: { shipment: { labelCost: 12, labelPaidBy: 'seller' } } }), 63);
  assert.equal(itemEarnings({ ...sold, details: { shipment: { labelCost: 12, labelPaidBy: 'buyer' } } }), 75);
  assert.equal(itemEarnings({ ...sold, details: { shipment: { labelCost: 12 } } }), 75);
});
