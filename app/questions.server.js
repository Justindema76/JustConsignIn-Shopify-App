// "Ask the seller": a signed-in shopper asks a question about an item.
//
// Messages go through the store: no emails or phone numbers are shared,
// and the store owner sees every question. The online seller answers
// questions on their own items (from their seller page); the store answers
// in-store items and can answer any question. When answering, the seller
// can choose to show the question and answer on the item page. Only
// answered questions can be public, never with the buyer's name, and never
// ones about price or meeting up. The store can hide any public answer.
// Questions are kept in the app's own records (one metaobject each).

import { askShopify, everyRecord } from './all-records.server.js';
import { loadSellerPortal, findSellerByCustomer } from './seller-portal.server.js';
import { hasMarketplace } from './billing.server.js';
import { isEmail } from './email-address.js';
import { emailReady } from './email.server.js';
import { emailAbout } from './shopper-emails.server.js';
import { buttonsFor, getStoreButtons, productKind } from './store-buttons.server.js';

const TYPE = 'jci_question';
const OPEN = 'open';
const ANSWERED = 'answered';
const MAX_OPEN_PER_ITEM = 3;

export class QuestionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const FIELDS = [
  { key: 'product', name: 'Item', type: 'product_reference' },
  { key: 'item_handle', name: 'Item record', type: 'single_line_text_field' },
  { key: 'consignor', name: 'Consignor', type: 'single_line_text_field' },
  { key: 'customer_id', name: 'Customer', type: 'single_line_text_field' },
  { key: 'email', name: 'Buyer email', type: 'single_line_text_field' },
  { key: 'name', name: 'Buyer name', type: 'single_line_text_field' },
  { key: 'question', name: 'Question', type: 'multi_line_text_field' },
  { key: 'answer', name: 'Answer', type: 'multi_line_text_field' },
  { key: 'status', name: 'Status', type: 'single_line_text_field' },
  { key: 'public', name: 'Show on item page', type: 'single_line_text_field' },
  { key: 'hidden', name: 'Hidden by store', type: 'single_line_text_field' },
  { key: 'created_at', name: 'Asked', type: 'date_time' },
  { key: 'answered_at', name: 'Answered', type: 'date_time' },
  { key: 'answered_by', name: 'Answered by', type: 'single_line_text_field' },
  { key: 'buyer_seen', name: 'Buyer saw the answer', type: 'single_line_text_field' },
];

const DEFINITION_QUERY = `#graphql
  query QuestionDefinition($type: String!) { metaobjectDefinitionByType(type: $type) { id fieldDefinitions { key } } }
`;
const CREATE_DEFINITION = `#graphql
  mutation CreateQuestionDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition { id }
      userErrors { field message code }
    }
  }
`;
const ADD_FIELDS = `#graphql
  mutation AddQuestionFields($id: ID!, $definition: MetaobjectDefinitionUpdateInput!) {
    metaobjectDefinitionUpdate(id: $id, definition: $definition) {
      userErrors { field message code }
    }
  }
`;
const LIST_QUERY = `#graphql
  query Questions($after: String) { metaobjects(type: "jci_question", first: 250, after: $after, sortKey: "updated_at", reverse: true) {
    nodes { id handle fields { key value } product: field(key: "product") { reference { ... on Product { title handle featuredMedia { preview { image { url } } } } } } }
    pageInfo { hasNextPage endCursor }
  } }
`;
const UPSERT = `#graphql
  mutation SaveQuestion($handle: MetaobjectHandleInput!, $metaobject: MetaobjectUpsertInput!) {
    metaobjectUpsert(handle: $handle, metaobject: $metaobject) {
      metaobject { id handle }
      userErrors { field message }
    }
  }
`;
const PRODUCT_QUERY = `#graphql
  query QuestionProduct($id: ID!) { product(id: $id) { id title handle status featuredMedia { preview { image { url } } } } }
`;

const graphql = askShopify;

const ready = new Set();
async function ensureDefinition(admin, shop) {
  const key = shop || 'shop';
  if (ready.has(key)) return;
  const found = await graphql(admin, DEFINITION_QUERY, { type: TYPE });
  if (!found.metaobjectDefinitionByType) {
    const data = await graphql(admin, CREATE_DEFINITION, {
      definition: { type: TYPE, name: 'Question', displayNameKey: 'question', fieldDefinitions: FIELDS },
    });
    const errors = (data.metaobjectDefinitionCreate?.userErrors || []).filter((error) => error.code !== 'TAKEN');
    if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
  } else {
    // Stores that had questions before the answer emails lack that field.
    const has = new Set((found.metaobjectDefinitionByType.fieldDefinitions || []).map((entry) => entry.key));
    const missing = FIELDS.filter((entry) => !has.has(entry.key));
    if (missing.length) {
      const data = await graphql(admin, ADD_FIELDS, {
        id: found.metaobjectDefinitionByType.id,
        definition: { fieldDefinitions: missing.map((entry) => ({ create: entry })) },
      });
      const errors = (data.metaobjectDefinitionUpdate?.userErrors || []).filter((error) => error.code !== 'TAKEN' && error.code !== 'OBJECT_FIELD_TAKEN');
      if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
    }
  }
  ready.add(key);
}

function productGid(value) {
  const text = String(value || '').trim();
  if (/^\d{1,20}$/.test(text)) return `gid://shopify/Product/${text}`;
  return /^gid:\/\/shopify\/Product\/\d{1,20}$/.test(text) ? text : '';
}

function customerNumber(value) {
  const id = String(value || '').trim();
  return /^\d{1,20}$/.test(id) ? id : '';
}

// --- Rules (exported for tests) ---------------------------------------------

// Contact details would let buyers and sellers deal around the store.
export function hasContactDetails(text) {
  const value = String(text || '');
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(value)) return true;
  if (/(\+?\d[\s.\-()]*){10,}/.test(value)) return true;
  if (/\b(whats\s?app|telegram|signal|snapchat|insta(gram)?\s*:|dm me|text me|call me|e-?mail me)\b/i.test(value)) return true;
  if (/\b(https?:\/\/|www\.)\S+/i.test(value)) return true;
  return false;
}

// Questions about price, offers or meeting up are never shown publicly.
export function staysPrivate(text) {
  return /\b(price|cheaper|discount|deal|offers?|cash|e-?transfer|paypal|venmo|meet|meetup|pick\s?up|pickup|in person|trade|swap)\b/i.test(String(text || ''))
    || /\$\s?\d/.test(String(text || ''));
}

// Cleans a question or answer. Throws if it can't be sent.
export function cleanMessage(raw, { what = 'question', min = 3, max = 600 } = {}) {
  const text = String(raw || '').replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < min) throw new QuestionError(what === 'answer' ? 'Write your answer first.' : 'Write your question first.');
  if (text.length > max) throw new QuestionError(`Keep it under ${max} characters.`);
  if (hasContactDetails(text)) {
    throw new QuestionError('Please leave out emails, phone numbers, links and other contact details. Messages stay in the store.');
  }
  return text;
}

function mapQuestion(node) {
  const field = Object.fromEntries((node.fields || []).map((entry) => [entry.key, entry.value]));
  return {
    id: node.handle,
    productId: field.product || '',
    product: node.product?.reference || null,
    itemHandle: field.item_handle || '',
    consignorId: field.consignor || '',
    customerId: field.customer_id || '',
    email: field.email || '',
    name: field.name || '',
    question: field.question || '',
    answer: field.answer || '',
    status: field.status || OPEN,
    isPublic: field.public === 'yes',
    hidden: field.hidden === 'yes',
    createdAt: field.created_at || '',
    answeredAt: field.answered_at || '',
    answeredBy: field.answered_by || '',
    buyerSeen: field.buyer_seen === 'yes',
  };
}

async function listQuestions(admin, shop) {
  await ensureDefinition(admin, shop);
  return (await everyRecord(admin, LIST_QUERY)).map(mapQuestion);
}

async function saveQuestion(admin, handle, values) {
  const fields = Object.entries(values).map(([key, value]) => ({ key, value: String(value ?? '') }));
  const data = await graphql(admin, UPSERT, { handle: { type: TYPE, handle }, metaobject: { fields } });
  const errors = data.metaobjectUpsert?.userErrors || [];
  if (errors.length) throw new Error(errors.map((error) => error.message).join(', '));
}

function describe(question, portal) {
  const item = portal.items.find((entry) => entry.handle === question.itemHandle) || null;
  const consignor = item ? portal.consignors.find((entry) => entry.id === item.consignorId) : null;
  return {
    ...question,
    title: item?.title || question.product?.title || '',
    itemNumber: item?.itemNumber || '',
    photo: item?.photo || question.product?.featuredMedia?.preview?.image?.url || null,
    productUrl: item?.productHandle || question.product?.handle ? `/products/${item?.productHandle || question.product.handle}` : '',
    ownProduct: !item && !question.itemHandle,
    online: Boolean(consignor?.details?.customerId),
    seller: consignor ? `${consignor.firstName} ${consignor.lastName}`.trim() : '',
  };
}

// The public form of a question: no buyer name, nothing private.
function publicView(question) {
  return { id: question.id, question: question.question, answer: question.answer, answeredAt: question.answeredAt };
}

// --- Shopper ------------------------------------------------------------------

export async function askQuestion(admin, customerIdValue, input, shop) {
  const customerId = customerNumber(customerIdValue);
  if (!(await hasMarketplace(admin, shop))) throw new QuestionError('This store is not taking questions.', 403);
  if (!customerId) throw new QuestionError('Sign in to ask the seller a question.', 401);
  const productId = productGid(input.productId);
  if (!productId) throw new QuestionError('That item could not be found.');
  const text = cleanMessage(input.question);

  const [portal, product, questions, chosen] = await Promise.all([
    loadSellerPortal(admin),
    graphql(admin, PRODUCT_QUERY, { id: productId }).then((data) => data.product),
    listQuestions(admin, shop),
    getStoreButtons(admin),
  ]);
  // No item record: one of the store's own products.
  const item = portal.items.find((entry) => entry.productId === productId) || null;
  if (!product || product.status !== 'ACTIVE') throw new QuestionError('This item is not for sale any more.');
  const seller = findSellerByCustomer(portal, customerId);
  if (seller && item && seller.id === item.consignorId) throw new QuestionError("You can't ask a question on your own item.");
  const owner = item ? portal.consignors.find((entry) => entry.id === item.consignorId) : null;
  const kind = productKind(item, owner);
  if (!buttonsFor(chosen.settings, { kind }).ask) {
    throw new QuestionError('This item is not taking questions.');
  }
  const open = questions.filter((entry) => entry.customerId === customerId && entry.productId === productId && entry.status === OPEN);
  if (open.length >= MAX_OPEN_PER_ITEM) {
    throw new QuestionError(`You have ${MAX_OPEN_PER_ITEM} questions waiting on this item. Wait for an answer first.`);
  }

  const email = isEmail(input.email) ? String(input.email).trim().slice(0, 200) : '';
  const handle = `question-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await saveQuestion(admin, handle, {
    product: productId,
    item_handle: item?.handle || '',
    consignor: item?.consignorId || '',
    customer_id: customerId,
    email,
    name: String(input.name || '').trim().split(/\s+/)[0].slice(0, 40),
    question: text,
    status: OPEN,
    public: 'no',
    hidden: 'no',
    created_at: new Date().toISOString(),
  });
  emailAbout(admin, 'newQuestion', {
    title: item?.title || product.title,
    photo: product.featuredMedia?.preview?.image?.url || '',
    question: text,
    name: input.name,
  }, kind === 'seller' ? owner : null);
  return { id: handle, willEmail: Boolean(email) && emailReady() };
}

// The shopper's own questions, newest first, for their watch list page.
// Opening the list marks new answers as seen.
export async function myQuestions(admin, customerIdValue, shop) {
  const customerId = customerNumber(customerIdValue);
  if (!customerId) return [];
  const [portal, questions] = await Promise.all([loadSellerPortal(admin), listQuestions(admin, shop)]);
  const mine = questions.filter((entry) => entry.customerId === customerId);
  const result = mine.map((entry) => describe(entry, portal)).map((entry) => ({
    id: entry.id,
    title: entry.title,
    photo: entry.photo,
    productUrl: entry.productUrl,
    question: entry.question,
    answer: entry.status === ANSWERED ? entry.answer : '',
    status: entry.status,
    isNew: entry.status === ANSWERED && !entry.buyerSeen,
    createdAt: entry.createdAt,
    answeredAt: entry.answeredAt,
  }));
  const unseen = mine.filter((entry) => entry.status === ANSWERED && !entry.buyerSeen);
  await Promise.all(unseen.map((entry) => saveQuestion(admin, entry.id, { buyer_seen: 'yes' }).catch(() => null)));
  return result;
}

// How many answers the shopper hasn't seen yet (for a badge).
export async function unseenAnswerCount(admin, customerIdValue, shop) {
  const customerId = customerNumber(customerIdValue);
  if (!customerId) return 0;
  const questions = await listQuestions(admin, shop);
  return questions.filter((entry) => entry.customerId === customerId && entry.status === ANSWERED && !entry.buyerSeen).length;
}

// Answered questions the seller chose to show, for the item page.
export async function publicQuestions(admin, productIdValue, shop) {
  const productId = productGid(productIdValue);
  if (!productId) return [];
  const questions = await listQuestions(admin, shop);
  return questions
    .filter((entry) => entry.productId === productId && entry.status === ANSWERED && entry.isPublic && !entry.hidden)
    .sort((a, b) => String(b.answeredAt).localeCompare(String(a.answeredAt)))
    .slice(0, 20)
    .map(publicView);
}

// True when the signed-in shopper is the online seller of this item, so the
// item page can leave out the "Ask the seller" button.
export async function isOwnItem(admin, customerIdValue, productIdValue) {
  const customerId = customerNumber(customerIdValue);
  const productId = productGid(productIdValue);
  if (!customerId || !productId) return false;
  const portal = await loadSellerPortal(admin);
  const seller = findSellerByCustomer(portal, customerId);
  if (!seller) return false;
  return portal.items.some((entry) => entry.productId === productId && entry.consignorId === seller.id);
}

// --- Seller and store ---------------------------------------------------------

// Questions on one online seller's items, for their seller page.
export async function sellerQuestions(admin, customerIdValue, shop) {
  const portal = await loadSellerPortal(admin);
  const seller = findSellerByCustomer(portal, customerNumber(customerIdValue));
  if (!seller) return [];
  const questions = await listQuestions(admin, shop);
  return questions
    .filter((entry) => entry.consignorId === seller.id)
    .map((entry) => describe(entry, portal))
    .map((entry) => ({
      id: entry.id,
      title: entry.title,
      photo: entry.photo,
      productUrl: entry.productUrl,
      question: entry.question,
      answer: entry.answer,
      status: entry.status,
      isPublic: entry.isPublic && !entry.hidden,
      hidden: entry.hidden,
      privateOnly: staysPrivate(entry.question),
      createdAt: entry.createdAt,
      buyer: entry.name || 'A buyer',
    }));
}

// Every question, for the store's Questions screen.
export async function allQuestions(admin, shop) {
  const [portal, questions] = await Promise.all([loadSellerPortal(admin), listQuestions(admin, shop)]);
  return questions.map((entry) => ({ ...describe(entry, portal), email: undefined, privateOnly: staysPrivate(entry.question) }));
}

// Answer one question. by: 'seller' (with their customer id) or 'store'.
// A question can be answered again to fix the answer.
export async function answerQuestion(admin, { questionId, answer, showPublic, by, customerId }, shop) {
  const questions = await listQuestions(admin, shop);
  const question = questions.find((entry) => entry.id === String(questionId || ''));
  if (!question) throw new QuestionError('That question could not be found.', 404);
  const portal = await loadSellerPortal(admin);
  if (by === 'seller') {
    const seller = findSellerByCustomer(portal, customerNumber(customerId));
    if (!seller || seller.id !== question.consignorId) throw new QuestionError('That question could not be found.', 404);
  }
  const text = cleanMessage(answer, { what: 'answer', min: 1, max: 1000 });
  const isPublic = Boolean(showPublic) && !staysPrivate(question.question);
  await saveQuestion(admin, question.id, {
    answer: text,
    status: ANSWERED,
    public: isPublic ? 'yes' : 'no',
    answered_at: new Date().toISOString(),
    answered_by: by === 'seller' ? 'seller' : 'store',
    buyer_seen: 'no',
  });
  // Fixing a typo in an answer doesn't email the shopper again.
  if (question.status !== ANSWERED) {
    const about = describe(question, portal);
    emailAbout(admin, 'questionAnswered', {
      title: about.title || 'your item',
      photo: about.photo || '',
      question: question.question,
      answer: text,
      email: question.email,
      handle: about.productUrl.replace('/products/', ''),
    });
  }
  return { status: ANSWERED, isPublic };
}

// The store hides or shows a public answer on the item page.
export async function setQuestionHidden(admin, { questionId, hidden }, shop) {
  const questions = await listQuestions(admin, shop);
  const question = questions.find((entry) => entry.id === String(questionId || ''));
  if (!question) throw new QuestionError('That question could not be found.', 404);
  await saveQuestion(admin, question.id, { hidden: hidden ? 'yes' : 'no' });
  return { hidden: Boolean(hidden) };
}
