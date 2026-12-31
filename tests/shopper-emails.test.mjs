import test from 'node:test';
import assert from 'node:assert/strict';
import { emailAbout, newOfferEmail, newQuestionEmail, offerDeclinedEmail, questionAnsweredEmail } from '../app/shopper-emails.server.js';
import { cleanStoreButtons, saveStoreButtons } from '../app/store-buttons.server.js';
import { isEmail } from '../app/email-address.js';
import { emailReady, sendEmail } from '../app/email.server.js';

const shop = (buttons) => ({
  name: 'My Store', email: 'owner@example.com', contactEmail: 'hello@example.com', currencyCode: 'CAD',
  myshopifyDomain: 'my-store.myshopify.com', primaryDomain: { url: 'https://mystore.example' },
  metafield: buttons ? { value: JSON.stringify(buttons) } : null,
});
const seller = { email: 'dana@example.com' };
const offer = { title: 'Blue vase', amount: 15, listPrice: 20, name: 'Sam Lee', note: 'Can you do this?' };

test('the store is emailed about its own and consigned items', () => {
  const mail = newOfferEmail(shop(), offer, null);
  assert.equal(mail.to, 'owner@example.com');
  assert.equal(mail.subject, 'New offer: $15.00 for Blue vase');
  assert.match(mail.text, /https:\/\/admin\.shopify\.com\/store\/my-store\/apps\/justconsignin\/app\/offers/);
  assert.doesNotMatch(mail.text, /Lee/); // first name only
});

test('an online seller is emailed about their own item, at their selling page', () => {
  for (const mail of [newOfferEmail(shop({ emailMe: false }), offer, seller), newQuestionEmail(shop(), { title: 'Scarf', question: 'Wool?' }, seller)]) {
    assert.equal(mail.to, 'dana@example.com');
    assert.match(mail.text, /https:\/\/mystore\.example\/apps\/sell/);
    assert.doesNotMatch(mail.text, /admin\.shopify/);
  }
});

test('the store can use another address or turn its emails off', () => {
  assert.equal(newQuestionEmail(shop({ emailTo: 'desk@example.com' }), { title: 'Lamp', question: 'Works?' }).to, 'desk@example.com');
  assert.equal(newQuestionEmail(shop({ emailMe: false }), { title: 'Lamp', question: 'Works?' }).to, '');
});

test('shoppers are told about answers and declined offers', () => {
  const no = offerDeclinedEmail(shop(), { ...offer, email: 'sam@example.com', handle: 'blue-vase' });
  assert.equal(no.to, 'sam@example.com');
  assert.equal(no.replyTo, 'hello@example.com');
  assert.match(no.text, /https:\/\/mystore\.example\/products\/blue-vase/);
  const yes = questionAnsweredEmail(shop(), { title: 'Lamp', question: 'Works?', answer: 'Yes', email: 'sam@example.com', handle: 'lamp' });
  assert.match(yes.text, /"Yes"/);
});

test('typed words can never add code to an email', () => {
  const mail = newQuestionEmail(shop(), { title: '<img src=x>', question: '<script>alert(1)</script>', name: '<b>Sam' });
  assert.doesNotMatch(mail.html, /<script|<img src=x|<b>Sam/);
});

test('a failed or impossible send never throws', async () => {
  const admin = (value) => ({ graphql: async () => ({ json: async () => ({ data: { shop: value } }) }) });
  const sent = [];
  assert.equal(await emailAbout(admin(shop()), 'newOffer', offer, null, async (mail) => { sent.push(mail); return true; }), true);
  assert.equal(sent[0].fromName, 'My Store');
  assert.equal(await emailAbout(admin(shop()), 'newOffer', offer, null, async () => { throw new Error('down'); }), false);
  assert.equal(await emailAbout(admin(shop()), 'offerDeclined', { ...offer, email: '' }, null, async () => assert.fail('sent')), false);
  assert.equal(await emailAbout({ graphql: async () => { throw new Error('down'); } }, 'newOffer', offer, null, async () => true), false);
});

test('nothing is sent until the mailbox is set', async () => {
  assert.equal(emailReady({}), false);
  assert.equal(await sendEmail({ to: 'a@example.com' }), false);
});

test('one plain address only', async () => {
  assert.equal(isEmail('a@example.com'), true);
  for (const bad of ['', 'a', 'a@b', 'a@example.com, b@example.com', 'a@example.com\nBcc: b@example.com', 'A <a@example.com>']) assert.equal(isEmail(bad), false);
  assert.equal(cleanStoreButtons({ emailTo: 'nope' }).emailTo, '');
  await assert.rejects(saveStoreButtons({}, { emailMe: true, emailTo: 'nope' }), /Check the email address/);
});
