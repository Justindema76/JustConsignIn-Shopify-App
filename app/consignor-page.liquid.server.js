// The in-store consignor's page, returned as Liquid through the app proxy so
// it sits inside the store's theme. Everything from the records is put on the
// page with textContent, never as HTML.

export const CONSIGNOR_PAGE_LIQUID = String.raw`
<script>window.JCI_MY_ITEMS = { logoutUrl: {{ routes.account_logout_url | json }} };</script>
{% raw %}
<style>
  .jci-my { max-width: 1240px; margin: 0 auto; padding: 32px 20px 64px; color: #14162b; font-family: 'Open Sans', sans-serif; font-size: 16px; line-height: 1.5; }
  .jci-my * { box-sizing: border-box; }
  .jci-my h1, .jci-my h2 { font-family: Montserrat, sans-serif; margin: 0; color: #14162b; letter-spacing: 0; text-transform: none; }
  .jci-my h1 { font-size: 34px; font-style: italic; font-weight: 900; line-height: 1.1; }
  .jci-my h2 { font-size: 18px; font-weight: 800; line-height: 1.3; }
  .jci-my p { margin: 0; }
  .jci-my button { font: inherit; cursor: pointer; }
  .jci-my-muted { color: #5a5d75; font-size: 14px; }
  .jci-my-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
  .jci-my-btn { display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 6px; min-height: 44px; padding: 0 20px; background: linear-gradient(90deg,#5b2fd6,#e8399a); color: #fff !important; font: 700 14px Montserrat, sans-serif !important; text-decoration: none; }
  .jci-my-btn[disabled] { opacity: .6; }
  .jci-my-link { border: 0; background: none; padding: 0; color: #5b2fd6; font-weight: 600 !important; font-size: 13px !important; text-decoration: none; }
  .jci-my-card { background: #fff; border: 1px solid #ece9f6; border-radius: 10px; box-shadow: 0 6px 18px rgba(91,47,214,.07); overflow: hidden; }
  .jci-my-pad { padding: 20px; }
  .jci-my-ask { max-width: 560px; margin: 24px auto; display: grid; gap: 12px; justify-items: start; }
  .jci-my-ask h1 { font-size: 28px; }
  .jci-my-error { color: #a5123f; font-weight: 600; }
  .jci-my-stats { display: grid; grid-template-columns: repeat(4,1fr); gap: 12px; margin-bottom: 16px; }
  .jci-my-stat { background: #fff; border: 1px solid #ece9f6; border-radius: 10px; padding: 16px 18px; min-width: 0; }
  .jci-my-stat span { display: block; font-size: 13px; font-weight: 600; color: #5a5d75; }
  .jci-my-stat b { font: italic 900 28px/1.3 Montserrat, sans-serif; color: #5b2fd6; }
  .jci-my-stat small { display: block; color: #5a5d75; font-size: 12px; }
  .jci-my-cols { display: grid; grid-template-columns: minmax(0,1fr) 320px; gap: 16px; align-items: start; }
  .jci-my-side { display: grid; gap: 16px; }
  .jci-my-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 16px 20px; }
  .jci-my-chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .jci-my-chips button { border: 1.5px solid #d9d3f3; background: #fff; border-radius: 999px; padding: 5px 13px; font-size: 13px; font-weight: 600; color: #14162b; }
  .jci-my-chips button.on { background: #5b2fd6; border-color: #5b2fd6; color: #fff; }
  .jci-my-item { display: grid; grid-template-columns: 56px minmax(0,1fr) 120px 80px 90px; gap: 14px; align-items: center; padding: 12px 20px; border-top: 1px solid #ece9f6; }
  .jci-my-item.head { padding: 8px 20px; font-size: 12px; color: #5a5d75; font-weight: 600; background: #faf8ff; }
  .jci-my-pic { display: block; width: 56px; height: 56px; border-radius: 6px; object-fit: cover; background: #ece6fb; }
  .jci-my-item b { display: block; font-size: 15px; line-height: 1.3; overflow-wrap: anywhere; }
  .jci-my-item small { color: #5a5d75; font-size: 13px; }
  .jci-my-item small.soon { color: #8a5a00; font-weight: 700; }
  .jci-my .r { text-align: right; font-variant-numeric: tabular-nums; }
  .jci-my-tag { justify-self: start; border-radius: 999px; padding: 4px 11px; font-size: 12px; font-weight: 700; white-space: nowrap; background: #eeecf4; color: #5a5d75; }
  .jci-my-tag.sale { background: #e5f6ee; color: #137a4a; }
  .jci-my-tag.sold { background: #fff1d6; color: #8a5a00; }
  .jci-my-tag.paid { background: #14162b; color: #fff; }
  .jci-my-pay { padding: 12px 0; border-top: 1px solid #ece9f6; }
  .jci-my-pay:first-of-type { margin-top: 12px; }
  .jci-my-line { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; }
  .jci-my-line + .jci-my-line { margin-top: 8px; }
  .jci-my-line > :first-child { min-width: 0; overflow-wrap: anywhere; }
  .jci-my-line > :last-child { text-align: right; flex: none; max-width: 65%; }
  .jci-my-receipt { margin-top: 10px; padding: 12px; border-radius: 6px; background: #faf8ff; }
  .jci-my-terms { margin-top: 12px; }
  .jci-my-empty { padding: 24px 20px; border-top: 1px solid #ece9f6; color: #5a5d75; }
  @media (max-width: 960px) { .jci-my-cols { grid-template-columns: 1fr; } }
  @media (max-width: 640px) {
    .jci-my { padding: 24px 14px 48px; }
    .jci-my h1 { font-size: 28px; }
    .jci-my-stats { grid-template-columns: 1fr 1fr; }
    .jci-my-stat { padding: 12px 14px; }
    .jci-my-stat b { font-size: 22px; }
    .jci-my-item.head { display: none; }
    .jci-my-item { grid-template-columns: 56px minmax(0,1fr) auto; row-gap: 4px; padding: 12px 14px; }
    .jci-my-item .jci-my-tag { grid-column: 2; }
    .jci-my-item .price { display: none; }
    .jci-my-item .share { grid-column: 3; grid-row: 1; }
  }
</style>
<div class="jci-my" id="jci-my" aria-live="polite"><p>Loading...</p></div>
<script>
(function () {
  var root = document.getElementById('jci-my');
  // Also shown at /apps/sell, so always use this page's own address.
  var base = window.location.pathname.replace(/\/$/, '').replace(/\/my-items$/, '') + '/my-items';
  var invite = new URLSearchParams(window.location.search).get('invite') || '';
  var state = null;
  var filter = 'all';
  var openReceipt = '';
  var STAGES = { ready: 'Not out yet', sale: 'For sale', sold: 'Payout coming', paid: 'Paid', returned: 'Returned', donated: 'Donated' };
  var FILTERS = [['all', 'All'], ['sale', 'For sale'], ['sold', 'Sold'], ['returned', 'Returned']];

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false || value === '') return;
      if (key === 'text') el.textContent = value;
      else if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) { if (child) el.appendChild(child); });
    return el;
  }
  function show(children) { root.textContent = ''; children.forEach(function (child) { if (child) root.appendChild(child); }); }
  function money(value) {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: state.currencyCode || 'CAD', currencyDisplay: 'narrowSymbol' }).format(value || 0); }
    catch (e) { return '$' + Number(value || 0).toFixed(2); }
  }
  function date(value) {
    var d = new Date(value && value.length === 10 ? value + 'T00:00:00' : value);
    return !value || isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }
  function count(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function call(options) {
    var url = base + (options ? '' : '?format=json' + (invite ? '&invite=' + encodeURIComponent(invite) : ''));
    return fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}, { headers: { Accept: 'application/json', 'Content-Type': 'application/json' } }))
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
          return data;
        });
      });
  }
  function logout() {
    var url = (window.JCI_MY_ITEMS || {}).logoutUrl || '/account/logout';
    return url + (url.indexOf('?') === -1 ? '?' : '&') + 'return_to=' + encodeURIComponent(base);
  }
  function login() {
    return '/customer_authentication/login?return_to=' + encodeURIComponent(base + (invite ? '?invite=' + encodeURIComponent(invite) : ''));
  }
  function ask(title, words, action, extra) {
    show([h('div', { class: 'jci-my-card jci-my-pad jci-my-ask' }, [h('h1', { text: title }), h('p', { text: words }), action, extra])]);
  }
  function load() {
    return call().then(function (data) { state = data; render(); })
      .catch(function (error) { ask('Your items', error.message); });
  }
  function connect(event) {
    var button = event.currentTarget;
    button.disabled = true;
    call({ method: 'POST', body: JSON.stringify({ invite: invite }) }).then(function () {
      invite = '';
      window.history.replaceState(null, '', base);
      return load();
    }).catch(function (error) {
      button.disabled = false;
      var old = root.querySelector('.jci-my-error');
      if (old) old.remove();
      button.after(h('p', { class: 'jci-my-error', role: 'alert', text: error.message }));
    });
  }
  function render() {
    if (state.connected) return dashboard();
    var link = state.invite;
    var out = state.signedIn ? h('a', { class: 'jci-my-link', href: logout(), text: 'Sign out' }) : null;
    if (link && !link.ok) return ask('This link no longer works', 'It was already used, or it is too old. Ask the store for a new one.', state.signedIn ? null : h('a', { class: 'jci-my-btn', href: login(), text: 'Sign in' }), out);
    if (link && state.signedIn) return ask('Is this you, ' + (link.firstName || 'there') + '?', 'Connect this login to see your items at ' + state.storeName + '. The link only works once.', h('button', { type: 'button', class: 'jci-my-btn', onclick: connect, text: 'Yes, show my items' }), out);
    if (link) return ask('Hi, ' + (link.firstName || 'there'), 'Sign in to see your items at ' + state.storeName + ', what has sold and what you are owed.', h('a', { class: 'jci-my-btn', href: login(), text: 'Sign in' }));
    if (state.signedIn) return ask('Your items', 'This login is not connected to a consignor yet. Ask the store for your private link.', null, out);
    ask('Your items', 'Sign in to see your items at the store.', h('a', { class: 'jci-my-btn', href: login(), text: 'Sign in' }));
  }
  function inFilter(item, key) {
    return key === 'all' || item.stage === key || (key === 'sale' && item.stage === 'ready')
      || (key === 'sold' && item.stage === 'paid') || (key === 'returned' && item.stage === 'donated');
  }
  function total(key) { return state.items.filter(function (item) { return inFilter(item, key); }).length; }
  function note(item) {
    if (item.stage === 'paid') return { text: item.datePaid ? 'Paid ' + date(item.datePaid) : 'Paid' };
    if (item.stage === 'sold') return { text: item.dateSold ? 'Sold ' + date(item.dateSold) : 'Sold' };
    if (item.daysLeft === null) return { text: '' };
    if (item.daysLeft < 0) return { text: 'Time is up: contact the store', soon: true };
    if (item.daysLeft === 0) return { text: 'Last day', soon: true };
    return { text: count(item.daysLeft, 'day') + ' left', soon: item.daysLeft <= 14 };
  }
  function row(item) {
    var n = note(item);
    return h('div', { class: 'jci-my-item' }, [
      item.photo ? h('img', { class: 'jci-my-pic', src: item.photo, alt: '', loading: 'lazy' }) : h('span', { class: 'jci-my-pic' }),
      h('div', {}, [h('b', { text: item.title }), h('small', { class: n.soon ? 'soon' : '', text: n.text })]),
      h('span', { class: 'jci-my-tag ' + item.stage, text: STAGES[item.stage] }),
      h('span', { class: 'r price', text: money(item.price) }),
      h('b', { class: 'r share', text: item.share === null ? '—' : money(item.share) })
    ]);
  }
  function line(label, value) { return h('div', { class: 'jci-my-line' }, [h('span', { class: 'jci-my-muted', text: label }), h('b', { text: value })]); }
  function payout(p) {
    var open = openReceipt === p.id;
    return h('div', { class: 'jci-my-pay' }, [
      h('div', { class: 'jci-my-line' }, [
        h('div', {}, [h('b', { text: date(p.date) || 'Payout' }), h('div', { class: 'jci-my-muted', text: (p.method ? p.method + ' · ' : '') + count(p.items.length, 'item') })]),
        h('div', {}, [h('b', { text: money(p.total) }), h('div', {}, [h('button', { type: 'button', class: 'jci-my-link', 'aria-expanded': String(open), onclick: function () { openReceipt = open ? '' : p.id; dashboard(); }, text: open ? 'Hide receipt' : 'Receipt' })])])
      ]),
      open ? h('div', { class: 'jci-my-receipt' }, p.items.map(function (item) { return line(item.title, money(item.amount)); }).concat([
        p.adjustment ? line('Adjustment', money(p.adjustment)) : null,
        line('Total paid', money(p.total)),
        p.reference ? line('Reference', p.reference) : null
      ])) : null
    ]);
  }
  function stat(label, value, small) { return h('div', { class: 'jci-my-stat' }, [h('span', { text: label }), h('b', { text: value }), h('small', { text: small })]); }
  function dashboard() {
    var waiting = state.items.filter(function (item) { return item.stage === 'sold'; }).length;
    var listed = state.items.filter(function (item) { return inFilter(item, filter); });
    var a = state.agreement;
    show([
      h('div', { class: 'jci-my-top' }, [
        h('div', {}, [h('h1', { text: 'Hi, ' + (state.firstName || 'there') }), h('p', { class: 'jci-my-muted', text: 'Your items at ' + state.storeName + ', updated as they sell.' })]),
        h('a', { class: 'jci-my-link', href: logout(), text: 'Sign out' })
      ]),
      h('div', { class: 'jci-my-stats' }, [
        stat('Owed to you', money(state.owed), count(waiting, 'sold item')),
        stat('Paid so far', money(state.paid), count(state.payouts.length, 'payout')),
        stat('For sale', String(total('sale')), 'Your share if all sell: ' + money(state.ifAllSell)),
        stat('Sold', String(total('sold')), 'Since you started')
      ]),
      h('div', { class: 'jci-my-cols' }, [
        h('div', { class: 'jci-my-card' }, [
          h('div', { class: 'jci-my-head' }, [h('h2', { text: 'Your items' }), h('div', { class: 'jci-my-chips' }, FILTERS.map(function (f) {
            return h('button', { type: 'button', class: filter === f[0] ? 'on' : '', 'aria-pressed': String(filter === f[0]), onclick: function () { filter = f[0]; dashboard(); }, text: f[1] + ' ' + total(f[0]) });
          }))]),
          h('div', { class: 'jci-my-item head' }, [h('span'), h('span', { text: 'Item' }), h('span', { text: 'Status' }), h('span', { class: 'r', text: 'Price' }), h('span', { class: 'r', text: 'Your share' })])
        ].concat(listed.length ? listed.map(row) : [h('div', { class: 'jci-my-empty', text: 'Nothing here yet.' })])),
        h('div', { class: 'jci-my-side' }, [
          h('div', { class: 'jci-my-card jci-my-pad' }, [h('h2', { text: 'Your payouts' })].concat(state.payouts.length ? state.payouts.map(payout) : [h('p', { class: 'jci-my-muted', text: 'No payouts yet.' })])),
          h('div', { class: 'jci-my-card jci-my-pad' }, [h('h2', { text: 'Your agreement' }), h('div', { class: 'jci-my-terms' }, [
            line('Your share', a.share + '% of the sale'),
            a.term ? line('Time in the store', /^\d+$/.test(a.term) ? count(Number(a.term), 'day') : a.term) : null,
            a.unsold ? line('If it doesn\'t sell', a.unsold) : null,
            a.paidBy ? line('Last paid by', a.paidBy) : null
          ])])
        ])
      ])
    ]);
  }
  load();
})();
</script>
{% endraw %}
`;
