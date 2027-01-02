// The two pages people see on the store: booking an appointment
// (/apps/sell/book) and signing up from the email (/apps/sell/signup).
// Returned through the app proxy, so they sit inside the store's theme and
// use its fonts. Everything typed by a person is put on the page with
// textContent or as a value, never as HTML.

const SHARED = String.raw`
<style>
  .jci-book { max-width: 620px; margin: 0 auto; padding: 32px 18px 64px; color: #262a24; font-size: 16px; line-height: 1.5; text-align: left; }
  .jci-book * { box-sizing: border-box; }
  .jci-book h1 { margin: 0 0 8px; color: inherit; font-size: 36px; line-height: 1.15; text-align: left; }
  .jci-book h2 { margin: 28px 0 0; padding-top: 18px; border-top: 1px solid #cfcabd; color: inherit; font-size: 21px; line-height: 1.3; text-align: left; }
  .jci-book p { margin: 0 0 8px; }
  .jci-book label.f { display: block; margin: 14px 0 0; font-size: 14px; font-weight: 600; }
  .jci-book label.f small { font-weight: 400; color: #55584f; }
  .jci-book input:not([type=checkbox]):not([type=file]), .jci-book select { display: block; width: 100%; height: 46px; margin: 5px 0 0; padding: 0 12px; border: 1px solid #8f8d83; border-radius: 7px; background-color: #fff; color: #262a24; font-weight: 400; font-size: 16px; font-family: inherit; }
  .jci-book input[readonly] { background-color: #e9e6df !important; }
  .jci-book .two { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
  .jci-book .item { margin: 14px 0 0; padding: 14px; border: 1px solid #cfcabd; border-radius: 10px; background: #fff; }
  .jci-book .top { display: flex; align-items: center; justify-content: space-between; min-height: 32px; }
  .jci-book button { font: inherit; cursor: pointer; }
  .jci-book .text { min-height: 40px; padding: 0 4px; border: 0; background: none; color: #94502f; font-weight: 600; font-size: 14px; }
  .jci-book .add, .jci-book .photo { display: flex; align-items: center; justify-content: center; gap: 12px; width: 100%; min-height: 46px; margin: 14px 0 0; padding: 6px 12px; border: 1px dashed #94502f; border-radius: 8px; background: none; color: #94502f; font-weight: 600; font-size: 15px; cursor: pointer; }
  .jci-book .photo { border: 1px solid #8f8d83; color: #262a24; }
  .jci-book .photo img { width: 56px; height: 56px; border-radius: 6px; object-fit: cover; }
  .jci-book .photo:focus-within { outline: 2px solid #262a24; outline-offset: 2px; }
  .jci-book .add[disabled] { border-color: #aaa; color: #666; cursor: default; }
  .jci-book .go { display: block; width: 100%; min-height: 50px; margin: 24px 0 0; padding: 12px; border: 0; border-radius: 8px; background: #30332c; color: #fff; font-weight: 700; font-size: 16px; }
  .jci-book .go[disabled] { opacity: .6; }
  .jci-book .check { display: flex; gap: 10px; align-items: flex-start; margin: 16px 0 0; }
  .jci-book .check input { flex: none; width: 22px; height: 22px; margin: 1px 0 0; }
  .jci-book .ok { margin: 12px 0 0; padding: 10px 14px; border-radius: 8px; background: #dcf5e5; color: #14532d; font-weight: 600; }
  .jci-book .bad { margin: 16px 0 0; padding: 10px 14px; border-radius: 8px; background: #fde8e8; color: #8f1414; font-weight: 600; }
  .jci-book .terms { max-height: 260px; margin: 12px 0 0; padding: 14px; overflow: auto; border: 1px solid #cfcabd; border-radius: 8px; background: #fff; font-size: 15px; white-space: pre-wrap; }
  .jci-book .hp { position: absolute; left: -9999px; }
  .jci-book .file { position: absolute; width: 1px; height: 1px; opacity: 0; }
  @media (max-width: 520px) { .jci-book { padding-top: 22px; } .jci-book h1 { font-size: 30px; } }
</style>
<div class="jci-book" id="jci-book"><p>Loading...</p></div>
<script>
window.JCIBook = (function () {
  var root = document.getElementById('jci-book');
  var base = window.location.pathname;
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') el.textContent = value;
      else if (key === 'value') el.value = value;
      else if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    });
    (children || []).forEach(function (child) { if (child) el.appendChild(child); });
    return el;
  }
  function show(children) { root.textContent = ''; children.forEach(function (child) { if (child) root.appendChild(child); }); }
  function message(title, words) { show([h('h1', { text: title }), h('p', { text: words })]); window.scrollTo(0, 0); }
  function reply(res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      return data;
    });
  }
  // A labelled box that keeps what is typed in data[key].
  function box(data, key, label, attrs, note) {
    var input = h('input', Object.assign({ type: 'text', value: data[key] || '', oninput: function () { data[key] = input.value; } }, attrs || {}));
    return h('label', { class: 'f' }, [h('span', { text: label }), note && h('small', { text: ' ' + note }), input]);
  }
  function pick(data, key, label, choices, note) {
    var select = h('select', { required: true, onchange: function () { data[key] = select.value; } },
      [h('option', { value: '', text: 'Choose' })].concat(choices.map(function (name) { return h('option', { value: name, text: name }); })));
    select.value = data[key] || '';
    return h('label', { class: 'f' }, [h('span', { text: label }), note && h('small', { text: ' ' + note }), select]);
  }
  function two(a, b) { return h('div', { class: 'two' }, [a, b]); }
  function person(data, lockEmail) {
    return [
      two(box(data, 'firstName', 'First Name', { required: true, maxlength: 80, autocomplete: 'given-name' }), box(data, 'lastName', 'Last Name', { required: true, maxlength: 80, autocomplete: 'family-name' })),
      two(box(data, 'phone', 'Phone', { required: true, type: 'tel', maxlength: 40, autocomplete: 'tel' }), box(data, 'email', 'Email', { required: true, type: 'email', maxlength: 200, autocomplete: 'email', readonly: lockEmail })),
      box(data, 'address', 'Address', { required: true, maxlength: 200, autocomplete: 'street-address' }),
      two(box(data, 'city', 'City', { required: true, maxlength: 100, autocomplete: 'address-level2' }), box(data, 'postalCode', 'Postal Code', { required: true, maxlength: 20, autocomplete: 'postal-code' }))
    ];
  }
  // Sends the form once; shows what is wrong beside the button.
  function form(children, label, send) {
    var error = h('div', { class: 'bad', role: 'alert', hidden: true });
    var button = h('button', { class: 'go', type: 'submit', text: label });
    return h('form', { onsubmit: function (event) {
      event.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'Sending...';
      error.hidden = true;
      send().catch(function (problem) {
        error.textContent = problem.message;
        error.hidden = false;
        button.disabled = false;
        button.textContent = label;
      });
    } }, children.concat([error, button]));
  }
  return { root: root, base: base, h: h, show: show, message: message, reply: reply, box: box, pick: pick, two: two, person: person, form: form };
}());
</script>
`;

export const BOOKING_PAGE_LIQUID = String.raw`{% raw %}${SHARED}
<script>
(function () {
  var B = window.JCIBook, h = B.h;
  var MAX = 5;
  var CONDITIONS = ['New with tags', 'New without tags', 'Like new', 'Good', 'Fair'];
  var page = null;
  var data = { items: [{}] };
  // Phone photos are large; shrink them before sending.
  function shrink(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) { resolve(blob || file); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }
  function photo(item) {
    var words = h('span', { text: item.photo ? 'Change the Photo' : 'Add a Photo' });
    var input = h('input', { class: 'file', type: 'file', accept: 'image/*', onchange: function () {
      var file = input.files[0];
      if (!file) return;
      words.textContent = 'Adding...';
      shrink(file).then(function (small) {
        if (item.preview) URL.revokeObjectURL(item.preview);
        item.photo = small;
        item.preview = URL.createObjectURL(small);
        label.replaceWith(photo(item));
      });
    } });
    var label = h('label', { class: 'photo' }, [item.preview && h('img', { src: item.preview, alt: '' }), words, input]);
    return label;
  }
  function itemBox(item, index, draw) {
    return h('div', { class: 'item', role: 'group', 'aria-label': 'Item ' + (index + 1) }, [
      h('div', { class: 'top' }, [
        h('b', { text: 'Item ' + (index + 1) }),
        data.items.length > 1 && h('button', { type: 'button', class: 'text', text: 'Remove', 'aria-label': 'Remove item ' + (index + 1), onclick: function () { data.items.splice(index, 1); draw(); } })
      ]),
      B.box(item, 'title', 'What Is It?', { required: true, maxlength: 120 }),
      B.two(B.pick(item, 'kind', 'Kind', page.kinds), B.box(item, 'brand', 'Brand', { maxlength: 80 })),
      B.two(B.box(item, 'size', 'Size', { maxlength: 40 }), B.pick(item, 'condition', 'Condition', CONDITIONS)),
      photo(item)
    ]);
  }
  function send() {
    var body = new FormData();
    body.append('booking', JSON.stringify(Object.assign({}, data, { items: data.items.map(function (item) {
      return { title: item.title, kind: item.kind, brand: item.brand, size: item.size, condition: item.condition };
    }) })));
    data.items.forEach(function (item, index) { if (item.photo) body.append('photo' + index, item.photo, 'photo.jpg'); });
    return fetch(B.base, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' }, body: body }).then(B.reply).then(function () {
      B.message('Thank You', "We have your request. We'll look at what you're bringing and email you soon.");
    });
  }
  function start() {
    var items = h('div');
    var add = h('button', { type: 'button', class: 'add', onclick: function () {
      data.items.push({});
      draw();
      items.lastChild.querySelector('input').focus();
    } });
    function draw() {
      items.textContent = '';
      data.items.forEach(function (item, index) { items.appendChild(itemBox(item, index, draw)); });
      add.disabled = data.items.length >= MAX;
      add.textContent = add.disabled ? '5 items is the most for one visit' : '+ Add Another Item (' + data.items.length + ' of 5)';
    }
    draw();
    B.show([
      h('h1', { text: 'Book a Visit' }),
      h('p', { text: "Tell us who you are and what you'd like to bring. We'll email you to confirm." }),
      B.form([h('h2', { text: 'About You' })].concat(B.person(data), [
        h('h2', { text: 'What Are You Bringing?' }), items, add,
        h('h2', { text: 'When?' }),
        B.two(B.box(data, 'day', 'Preferred Day', { type: 'date', required: true, min: page.today }), B.pick(data, 'time', 'Best Time', ['Morning', 'Afternoon', 'Evening'])),
        h('div', { class: 'hp', 'aria-hidden': 'true' }, [B.box(data, 'website', 'Leave this empty', { tabindex: '-1', autocomplete: 'off' })])
      ]), 'Request an Appointment', send)
    ]);
  }
  fetch(B.base + '?format=json', { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(B.reply).then(function (result) {
    page = result;
    if (page.open) start();
    else B.message('Book a Visit', 'This store is not taking appointments online right now.');
  }).catch(function (error) { B.message('Book a Visit', error.message); });
}());
</script>{% endraw %}`;

export const SIGNUP_PAGE_LIQUID = String.raw`{% raw %}${SHARED}
<script>
(function () {
  var B = window.JCIBook, h = B.h;
  var link = new URLSearchParams(window.location.search).get('link') || '';
  var data = {};
  function done(visit) { B.message("You're Signed Up", "We'll see you " + visit + '. Nothing else to fill in.'); }
  function start(page) {
    data = page.person;
    var agree = h('input', { type: 'checkbox', required: true, onchange: function () { data.agree = agree.checked; } });
    B.show([
      h('h1', { text: 'Become a Consignor' }),
      h('p', { text: 'Your appointment: ' + page.visit + '.' }),
      h('p', { text: 'Bringing: ' + page.items.join(', ') + '.' }),
      h('div', { class: 'ok', text: '\u2713 Filled in from your booking' }),
      B.form(B.person(data, true).concat([
        B.pick(data, 'unsoldPreference', "If Something Doesn't Sell", ['Please return', 'Donation okay', 'Ask me first']),
        h('h2', { text: 'Consignment Terms' }),
        h('div', { class: 'terms', tabindex: '0', text: page.terms }),
        h('label', { class: 'check' }, [agree, h('span', { text: 'I agree to the consignment terms. I get ' + page.share + '% when my item sells.' })])
      ]), 'Sign Up', function () {
        return fetch(B.base, { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({}, data, { link: link })) })
          .then(B.reply).then(function () { done(page.visit); });
      })
    ]);
  }
  fetch(B.base + '?format=json&link=' + encodeURIComponent(link), { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(B.reply).then(function (page) {
    if (page.done) done(page.visit);
    else start(page);
  }).catch(function (error) { B.message('Become a Consignor', error.message); });
}());
</script>{% endraw %}`;
