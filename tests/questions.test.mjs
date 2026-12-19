import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMessage, hasContactDetails, staysPrivate, QuestionError } from '../app/questions.server.js';

test('contact details are caught', () => {
  assert.equal(hasContactDetails('email me at sam@example.com'), true);
  assert.equal(hasContactDetails('call 416 555 0199'), true);
  assert.equal(hasContactDetails('(416) 555-0199'), true);
  assert.equal(hasContactDetails('whatsapp me'), true);
  assert.equal(hasContactDetails('see www.mysite.com'), true);
  assert.equal(hasContactDetails('What size is the waist? 32 or 34?'), false);
  assert.equal(hasContactDetails('Does it come with the box and 2 dust bags?'), false);
});

test('price and meet-up questions stay private', () => {
  assert.equal(staysPrivate('Would you take a lower price?'), true);
  assert.equal(staysPrivate('Can we meet up downtown?'), true);
  assert.equal(staysPrivate('Is pickup possible?'), true);
  assert.equal(staysPrivate('Would you do $400?'), true);
  assert.equal(staysPrivate('Are there any scratches on the case?'), false);
  assert.equal(staysPrivate('What are the measurements?'), false);
});

test('messages are cleaned and checked', () => {
  assert.equal(cleanMessage('  Is   it  real leather?  '), 'Is it real leather?');
  assert.throws(() => cleanMessage(''), QuestionError);
  assert.throws(() => cleanMessage('x'.repeat(601)), QuestionError);
  assert.throws(() => cleanMessage('text me 4165550199'), QuestionError);
  assert.equal(cleanMessage('Yes', { what: 'answer', min: 1 }), 'Yes');
});
