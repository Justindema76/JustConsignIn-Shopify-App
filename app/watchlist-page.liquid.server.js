// The watch list page, returned as Liquid through the app proxy so it sits
// inside the store's theme. Text from products is put on the page with
// textContent, never as HTML.

export const WATCHLIST_PAGE_LIQUID = String.raw`
{% raw %}
<style>
  .jci-watch { max-width: 1100px; margin: 0 auto; padding: 32px 16px 64px; font-family: 'Open Sans', sans-serif; color: #14162b; }
  .jci-watch h1 { margin: 0 0 6px; font-family: Montserrat, sans-serif; font-weight: 900; font-size: 38px; line-height: 1.05; }
  .jci-watch p { margin: 0 0 16px; color: #5a5d75; }
  .jci-watch-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 18px; }
  .jci-watch-card { display: flex; flex-direction: column; gap: 6px; background: #fff; border: 1px solid #ece9f6; border-radius: 10px; padding: 12px; }
  .jci-watch-card a { color: inherit; text-decoration: none; }
  .jci-watch-card img, .jci-watch-card .jci-noimg { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; background: #ece6fb; display: block; }
  .jci-watch-card b { font-size: 15px; }
  .jci-watch-card small { color: #5a5d75; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; font-weight: 700; }
  .jci-watch-price { font-family: Montserrat, sans-serif; font-weight: 900; font-style: italic; font-size: 18px; color: #5b2fd6; }
  .jci-watch-sold { font-size: 12px; font-weight: 700; background: #14162b; color: #fff; border-radius: 999px; padding: 3px 10px; align-self: flex-start; }
  .jci-watch-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 20px; border: 0; border-radius: 6px; background: linear-gradient(90deg,#5b2fd6,#e8399a); color: #fff; font-family: Montserrat, sans-serif; font-weight: 700; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; text-decoration: none; cursor: pointer; }
  .jci-watch-remove { min-height: 40px; border: 0; background: none; color: #5b2fd6; font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; align-self: flex-start; padding: 0; }
</style>
<div class="jci-watch" id="jci-watch" aria-live="polite"><p>Loading...</p></div>
<script>
(function () {
  var root = document.getElementById('jci-watch');
  var base = window.location.pathname.replace(/\/$/, '');
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') el.textContent = value;
      else if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value);
    });
    (children || []).forEach(function (child) { if (child) el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child); });
    return el;
  }
  function money(value, currency) {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'CAD' }).format(value || 0); }
    catch (e) { return '$' + Number(value || 0).toFixed(2); }
  }
  function show(children) { root.innerHTML = ''; children.forEach(function (c) { root.appendChild(c); }); }
  var offerBase = base.replace(/\/watchlist$/, '/offer');
  function load() {
    fetch(base + '?format=json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(render)
      .then(loadOffers)
      .then(loadQuestions)
      .catch(function () { show([h('h1', { class: 'jc-h2', text: 'Your watch list' }), h('p', { text: 'Could not load your watch list. Please refresh.' })]); });
  }
  var OFFER_STATUS = { pending: 'Waiting for the seller', accepted: 'Accepted', declined: 'Declined', closed: 'Closed, the item sold' };
  function loadOffers() {
    return fetch(offerBase + '?format=json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var offers = (data && data.offers) || [];
        if (!offers.length) return;
        root.appendChild(h('h2', { text: 'Your offers', style: 'margin:32px 0 12px;font-family:Montserrat,sans-serif;font-weight:800' }));
        root.appendChild(h('div', { class: 'jci-watch-grid' }, offers.map(function (o) {
          return h('div', { class: 'jci-watch-card' }, [
            o.productUrl ? h('a', { href: o.productUrl }, [o.photo ? h('img', { src: o.photo, alt: o.title, loading: 'lazy' }) : h('span', { class: 'jci-noimg' })]) : null,
            h('b', { text: o.title || 'Item' }),
            h('span', { class: 'jci-watch-price', text: 'You offered ' + money(o.amount) }),
            h('small', { text: OFFER_STATUS[o.status] || o.status }),
            o.checkoutUrl ? h('a', { class: 'jci-watch-btn', href: o.checkoutUrl, text: 'Check out at your price' }) : null,
            o.checkoutUrl ? h('small', { text: 'Shipping will be determined at checkout.' }) : null
          ]);
        })));
      })
      .catch(function () {});
  }
  var questionBase = base.replace(/\/watchlist$/, '/question');
  function loadQuestions() {
    return fetch(questionBase + '?mine=1&format=json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var questions = (data && data.questions) || [];
        if (!questions.length) return;
        root.appendChild(h('h2', { text: 'Your questions', style: 'margin:32px 0 12px;font-family:Montserrat,sans-serif;font-weight:800' }));
        root.appendChild(h('div', { class: 'jci-watch-grid' }, questions.map(function (q) {
          return h('div', { class: 'jci-watch-card' }, [
            q.productUrl ? h('a', { href: q.productUrl }, [q.photo ? h('img', { src: q.photo, alt: q.title, loading: 'lazy' }) : h('span', { class: 'jci-noimg' })]) : null,
            h('b', { text: q.title || 'Item' }),
            q.isNew ? h('span', { class: 'jci-watch-sold', style: 'background:#e8399a', text: 'New answer' }) : null,
            h('p', { style: 'margin:0;color:#14162b', text: 'You asked: ' + q.question }),
            q.answer
              ? h('p', { style: 'margin:0;color:#14162b;font-weight:600', text: 'Seller: ' + q.answer })
              : h('small', { text: 'Waiting for the seller' })
          ]);
        })));
      })
      .catch(function () {});
  }
  function remove(id) {
    fetch(base, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ productId: id, on: false }) })
      .then(load);
  }
  function render(data) {
    if (!data || !data.signedIn) {
      show([
        h('h1', { class: 'jc-h2', text: 'Your watch list' }),
        h('p', { text: 'Sign in to save items and find them here later.' }),
        h('a', { class: 'jci-watch-btn', href: '/customer_authentication/login?return_to=' + encodeURIComponent(base), text: 'Sign in' })
      ]);
      return;
    }
    var products = data.products || [];
    if (!products.length) {
      show([
        h('h1', { class: 'jc-h2', text: 'Your watch list' }),
        h('p', { text: 'Nothing saved yet. Tap the heart on any item to save it here.' }),
        h('a', { class: 'jci-watch-btn', href: '/collections/all', text: 'Shop all' })
      ]);
      return;
    }
    show([
      h('h1', { class: 'jc-h2', text: 'Your watch list' }),
      h('p', { text: products.length + (products.length === 1 ? ' item. ' : ' items. ') + 'Every item is one of a kind, so buy it before someone else does.' }),
      h('div', { class: 'jci-watch-grid' }, products.map(function (p) {
        return h('div', { class: 'jci-watch-card' }, [
          h('a', { href: p.url }, [p.image ? h('img', { src: p.image, alt: p.imageAlt || p.title, loading: 'lazy' }) : h('span', { class: 'jci-noimg' })]),
          p.brand ? h('small', { text: p.brand }) : null,
          h('a', { href: p.url }, [h('b', { text: p.title })]),
          h('span', { class: 'jci-watch-price', text: money(p.price, p.currency) }),
          p.available ? null : h('span', { class: 'jci-watch-sold', text: 'Sold' }),
          h('button', { type: 'button', class: 'jci-watch-remove', onclick: function () { remove(p.id); }, text: 'Remove' })
        ]);
      }))
    ]);
  }
  load();
})();
</script>
{% endraw %}
`;
