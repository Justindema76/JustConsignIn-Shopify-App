// The emails about offers and questions.
//
//   new offer or question   to whoever answers it: the online seller for
//                           their own item, the store for everything else
//   offer declined          to the shopper
//   question answered       to the shopper
//
// An accepted offer already gets Shopify's own checkout email. A problem
// sending never stops an offer or question from being saved.

import { isEmail } from './email-address.js';
import { emailReady, sendEmail } from './email.server.js';
import { parseStoreButtons } from './store-buttons.server.js';

const SHOP = `#graphql
  query EmailShop {
    shop {
      name email contactEmail currencyCode myshopifyDomain
      primaryDomain { url }
      metafield(namespace: "justconsignin", key: "store_buttons") { value }
    }
  }
`;

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (mark) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[mark]));

export function price(value, currencyCode) {
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency: currencyCode || 'CAD', currencyDisplay: 'narrowSymbol' }).format(Number(value) || 0);
  } catch {
    return `$${Number(value || 0).toFixed(2)}`;
  }
}

// One plain layout for every email. Everything typed by a person is escaped.
export function layout({ storeName, heading, lines = [], quote = '', quoteBy = '', photo = '', button, footer }) {
  const text = [heading, '', ...lines, ...(quote ? ['', `${quoteBy ? `${quoteBy}: ` : ''}"${quote}"`] : []), '', `${button.label}: ${button.url}`, '', footer].join('\n');
  const image = /^https:\/\//.test(photo) ? `<img src="${escape(photo)}" width="96" alt="" style="display:block;width:96px;height:auto;border-radius:6px;margin:0 0 16px">` : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:24px 12px;background:#f3f2f8;font-family:Arial,Helvetica,sans-serif;color:#14162b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:10px"><tr><td style="padding:26px 28px">
<p style="margin:0 0 18px;font-size:14px;font-weight:bold;color:#4a4d64">${escape(storeName)}</p>
${image}<h1 style="margin:0 0 12px;font-size:22px;line-height:1.3">${escape(heading)}</h1>
${lines.map((line) => `<p style="margin:0 0 10px;font-size:16px;line-height:1.5">${escape(line)}</p>`).join('\n')}
${quote ? `<div style="margin:14px 0;padding:12px 16px;background:#f3f2f8;border-radius:6px;font-size:16px;line-height:1.5">${quoteBy ? `<b>${escape(quoteBy)}</b><br>` : ''}${escape(quote).replace(/\n/g, '<br>')}</div>` : ''}
<p style="margin:20px 0 4px"><a href="${escape(button.url)}" style="display:inline-block;padding:13px 22px;background:#5b2fd6;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;border-radius:6px">${escape(button.label)}</a></p>
</td></tr></table>
<p style="max-width:520px;margin:16px auto 0;font-size:13px;line-height:1.5;color:#5a5d75">${escape(footer)}</p>
</td></tr></table></body></html>`;
  return { text, html };
}

const adminPage = (shop, page) => `https://admin.shopify.com/store/${String(shop.myshopifyDomain || '').replace('.myshopify.com', '')}/apps/justconsignin/app/${page}`;
const storePage = (shop, path) => `${String(shop.primaryDomain?.url || `https://${shop.myshopifyDomain}`).replace(/\/$/, '')}${path}`;
const productPage = (shop, handle) => storePage(shop, handle ? `/products/${handle}` : '/');
const firstName = (value) => String(value || '').trim().split(/\s+/)[0];

// Who answers, their link and their footer. seller: the online seller's
// record when the item is theirs.
function answerer(shop, seller, page) {
  if (seller) {
    return {
      to: seller.email,
      replyTo: shop.contactEmail || shop.email,
      url: storePage(shop, '/apps/sell'),
      footer: `You're getting this because you sell on ${shop.name}.`,
    };
  }
  const settings = parseStoreButtons(shop.metafield?.value);
  return {
    to: settings.emailMe ? settings.emailTo || shop.email : '',
    url: adminPage(shop, page),
    footer: 'To change or stop these emails, open JustConsignIn in Shopify, then Settings, Sell with us.',
  };
}

export function newOfferEmail(shop, { title, photo, amount, listPrice, name, note }, seller) {
  const who = answerer(shop, seller, 'offers');
  const buyer = firstName(name) || 'A shopper';
  return {
    to: who.to,
    replyTo: who.replyTo,
    subject: `New offer: ${price(amount, shop.currencyCode)} for ${title}`,
    ...layout({
      storeName: shop.name,
      photo,
      heading: `${buyer} offered ${price(amount, shop.currencyCode)}`,
      lines: [`For: ${title}`, `Your price: ${price(listPrice, shop.currencyCode)}`],
      quote: note,
      quoteBy: note ? `${buyer} wrote` : '',
      button: { label: 'Accept or decline', url: who.url },
      footer: who.footer,
    }),
  };
}

export function newQuestionEmail(shop, { title, photo, question, name }, seller) {
  const who = answerer(shop, seller, 'questions');
  const buyer = firstName(name) || 'A shopper';
  return {
    to: who.to,
    replyTo: who.replyTo,
    subject: `New question about ${title}`,
    ...layout({
      storeName: shop.name,
      photo,
      heading: `${buyer} asked a question`,
      lines: [`About: ${title}`],
      quote: question,
      button: { label: 'Answer the question', url: who.url },
      footer: `Answer with the button, not by replying to this email. ${who.footer}`,
    }),
  };
}

export function offerDeclinedEmail(shop, { title, photo, amount, listPrice, email, handle }) {
  return {
    to: email,
    replyTo: shop.contactEmail || shop.email,
    subject: `Your offer for ${title}`,
    ...layout({
      storeName: shop.name,
      photo,
      heading: "Your offer wasn't accepted",
      lines: [`You offered ${price(amount, shop.currencyCode)} for ${title}.`, `If it's still available, you can buy it for ${price(listPrice, shop.currencyCode)} or make another offer.`],
      button: { label: 'See the item', url: productPage(shop, handle) },
      footer: `You're getting this because you made an offer at ${shop.name}.`,
    }),
  };
}

export function questionAnsweredEmail(shop, { title, photo, question, answer, email, handle }) {
  return {
    to: email,
    replyTo: shop.contactEmail || shop.email,
    subject: `Your question about ${title} was answered`,
    ...layout({
      storeName: shop.name,
      photo,
      heading: 'Your question was answered',
      lines: [`About: ${title}`, `You asked: ${question}`],
      quote: answer,
      quoteBy: 'The answer',
      button: { label: 'See the item', url: productPage(shop, handle) },
      footer: `You're getting this because you asked a question at ${shop.name}.`,
    }),
  };
}

const MAKERS = { newOffer: newOfferEmail, newQuestion: newQuestionEmail, offerDeclined: offerDeclinedEmail, questionAnswered: questionAnsweredEmail };

// Runs after the reply has gone to the shopper, so nobody waits for it.
export async function emailAbout(admin, kind, details, seller = null, send = sendEmail) {
  try {
    if (send === sendEmail && !emailReady()) return false;
    const response = await admin.graphql(SHOP);
    const shop = (await response.json()).data?.shop;
    if (!shop) return false;
    const message = MAKERS[kind](shop, details, seller);
    if (!isEmail(message.to)) return false;
    return await send({ ...message, fromName: shop.name });
  } catch (error) {
    // Never the address or the message, only what went wrong.
    console.error(`Could not send the ${kind} email`, error?.code || error?.name || 'error');
    return false;
  }
}
