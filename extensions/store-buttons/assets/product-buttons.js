/* JustConsignIn: Make an offer, Ask the seller and Add to watch list. */
(function () {
  if (window.jciProductButtons) return;
  window.jciProductButtons = true;
  var root = ((window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || '/') + 'apps/sell/';
  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1z"/></svg>';
  var WRONG = 'Something went wrong. Please try again.';
  var count = 0;

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function money(cents, currency) {
    try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency, currencyDisplay: 'narrowSymbol' }).format(cents / 100); }
    catch (error) { return '$' + (cents / 100).toFixed(2); }
  }
  function post(path, body) {
    return fetch(root + path, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body)
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) {
        return { ok: response.ok && !data.error, status: response.status, data: data };
      });
    });
  }

  // A button that opens a small form under it.
  function opener(box, name, build, signedIn) {
    if (!signedIn) {
      var link = el('a', 'jci-pb__btn', name);
      link.href = box.dataset.login;
      box.appendChild(link);
      return;
    }
    var button = el('button', 'jci-pb__btn', name);
    var form = el('form', 'jci-pb__form');
    var message = el('p', 'jci-pb__msg');
    count += 1;
    form.id = 'jci-pb-' + count;
    form.hidden = true;
    message.hidden = true;
    message.setAttribute('role', 'status');
    button.type = 'button';
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', form.id);
    button.addEventListener('click', function () {
      form.hidden = !form.hidden;
      button.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) form.querySelector('input,textarea').focus();
    });
    var job = build(form);
    var send = el('button', 'jci-pb__send', job.send);
    send.type = 'submit';
    form.appendChild(send);
    form.appendChild(message);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      send.disabled = true;
      message.hidden = true;
      post(job.path, job.body()).then(function (result) {
        if (result.status === 401) { window.location.href = box.dataset.login; return; }
        message.hidden = false;
        message.className = 'jci-pb__msg jci-pb__msg--' + (result.ok ? 'ok' : 'bad');
        message.textContent = result.ok ? result.data.message : result.data.error || WRONG;
        if (result.ok) form.reset();
        send.disabled = false;
      }).catch(function () {
        message.hidden = false;
        message.className = 'jci-pb__msg jci-pb__msg--bad';
        message.textContent = WRONG;
        send.disabled = false;
      });
    });
    box.appendChild(button);
    box.appendChild(form);
  }

  function field(form, label, control) {
    var wrap = el('label', '', label);
    wrap.appendChild(control);
    form.appendChild(wrap);
    return control;
  }

  function show(box, state) {
    var id = box.dataset.product;
    box.textContent = '';
    if (state.soldBy && box.dataset.soldBy === 'true' && (state.offer || state.ask) && !document.querySelector('.jc-sold')) {
      var by = el('p', 'jci-pb__by', 'Sold by ');
      by.appendChild(el('strong', '', state.soldBy));
      box.appendChild(by);
    }
    if (state.offer) {
      opener(box, 'Make an offer', function (form) {
        form.appendChild(el('p', '', 'Asking price: ' + money(Number(box.dataset.price), box.dataset.currency)));
        var amount = el('input');
        amount.type = 'number'; amount.min = '1'; amount.step = '0.01'; amount.inputMode = 'decimal'; amount.required = true;
        field(form, 'Your offer ($)', amount);
        var note = el('textarea');
        note.rows = 2; note.maxLength = 500;
        field(form, 'Note (optional)', note);
        form.appendChild(el('p', '', 'If your offer is accepted, we email you a checkout link at your price. Shipping will be determined at checkout.'));
        return { path: 'offer', send: 'Send offer', body: function () {
          return { productId: id, amount: amount.value, note: note.value, email: box.dataset.email, name: box.dataset.name };
        } };
      }, state.signedIn);
    }
    if (state.ask) {
      opener(box, state.askLabel || 'Ask a question', function (form) {
        var question = el('textarea');
        question.rows = 3; question.maxLength = 600; question.required = true;
        field(form, 'Your question', question);
        form.appendChild(el('p', '', 'Messages go through the store. Please leave out emails, phone numbers and links.'));
        return { path: 'question', send: 'Send question', body: function () {
          return { productId: id, question: question.value, email: box.dataset.email, name: box.dataset.name };
        } };
      }, state.signedIn);
    }
    if (state.watch) watch(box, id, state);
    if (state.questions && state.questions.length) {
      var list = el('ul', 'jci-pb__qa');
      state.questions.forEach(function (entry) {
        var row = el('li');
        var asked = el('p');
        asked.appendChild(el('strong', '', entry.question));
        row.appendChild(asked);
        row.appendChild(el('p', '', entry.answer));
        list.appendChild(row);
      });
      box.appendChild(list);
    }
  }

  function watch(box, id, state) {
    var button = el('button', 'jci-pb__btn');
    var more = el('a', 'jci-pb__more', 'See your watch list');
    var words = el('span');
    button.type = 'button';
    button.innerHTML = HEART;
    button.appendChild(words);
    more.href = root + 'watchlist';
    function paint(on) {
      button.setAttribute('aria-pressed', String(on));
      words.textContent = on ? 'On your watch list' : 'Add to watch list';
      more.hidden = !on;
    }
    paint(state.watching);
    button.addEventListener('click', function () {
      if (!state.signedIn) { window.location.href = box.dataset.login; return; }
      var on = button.getAttribute('aria-pressed') !== 'true';
      button.disabled = true;
      paint(on);
      post('watchlist', { productId: id, on: on }).then(function (result) {
        if (result.status === 401) window.location.href = box.dataset.login;
        else if (!result.ok) paint(!on);
      }).catch(function () { paint(!on); }).then(function () { button.disabled = false; });
    });
    box.appendChild(button);
    box.appendChild(more);
  }

  function start(scope) {
    scope.querySelectorAll('[data-jci-buttons]').forEach(function (box) {
      if (box.dataset.ready) return;
      box.dataset.ready = '1';
      fetch(root + 'buttons?productId=' + encodeURIComponent(box.dataset.product), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (response) { return response.ok ? response.json() : null; })
        .then(function (state) { if (state) show(box, state); })
        .catch(function () {});
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { start(document); });
  else start(document);
  // The theme editor redraws a section when its settings change.
  document.addEventListener('shopify:section:load', function (event) { start(event.target); });
})();
