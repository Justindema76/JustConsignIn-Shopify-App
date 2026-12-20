import test from 'node:test';
import assert from 'node:assert/strict';
import { itemEarnings, labelCostOf } from '../app/lib/earnings.js';
import { cleanLabelCost, countryCodeOf, labelPackage, provinceCodeOf, sellerOrigin } from '../app/seller-orders.server.js';

test('label cost comes off the seller share', () => {
  assert.equal(itemEarnings({ salePrice: 520, commissionPct: 75 }), 390);
  assert.equal(itemEarnings({ salePrice: 520, commissionPct: 75, labelCost: 14.25 }), 375.75);
  assert.equal(itemEarnings({ salePrice: 100 }, 50), 50);
  assert.equal(labelCostOf({ details: { shipment: { labelCost: 9.5 } } }), 9.5);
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

test('label cost the store types in', () => {
  assert.equal(cleanLabelCost('$14.25').cost, 14.25);
  assert.ok(cleanLabelCost('').problem);
  assert.ok(cleanLabelCost('0').problem);
});
