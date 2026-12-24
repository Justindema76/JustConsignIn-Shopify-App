// The "Sell with us" storefront page, returned as Liquid through the app
// proxy so it sits inside the store's own theme.
//
// Only the first <script> uses Liquid, to read the store's sign-in link
// and prefill the signed-in customer's name. Everything else is wrapped in
// {% raw %} so seller text and code can never be read as Liquid. All
// seller-entered text is put on the page with textContent, never as HTML.
//
// Written without template-literal placeholders on purpose: this whole file
// is one String.raw literal.

export const SELLER_PAGE_LIQUID = String.raw`
<script>
  window.JCI_SELLER_PAGE = {
    loginUrl: {{ routes.account_login_url | json }},
    logoutUrl: {{ routes.account_logout_url | json }},
    customer: {% if customer %}{ "firstName": {{ customer.first_name | json }}, "lastName": {{ customer.last_name | json }}, "email": {{ customer.email | json }}, "phone": {{ customer.phone | json }}{% if customer.default_address %}, "address": {{ customer.default_address.address1 | json }}, "city": {{ customer.default_address.city | json }}, "province": {{ customer.default_address.province | json }}, "postalCode": {{ customer.default_address.zip | json }}, "country": {{ customer.default_address.country | json }}{% endif %} }{% else %}null{% endif %}
  };
</script>
{% raw %}
<style>
  .jci-sell { max-width: 960px; margin: 0 auto; padding: 32px 16px 64px; font-size: 16px; line-height: 1.5; color: inherit; }
  .jci-sell * { box-sizing: border-box; }
  .jci-sell h1 { margin: 0 0 6px; font-size: 32px; line-height: 1.15; }
  .jci-sell h2 { margin: 0 0 12px; font-size: 20px; }
  .jci-sell p { margin: 0 0 12px; }
  .jci-muted { opacity: .75; }
  .jci-card { border: 1px solid rgba(0,0,0,.14); border-radius: 14px; padding: 20px; margin: 0 0 16px; background: rgba(255,255,255,.6); }
  .jci-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; }
  .jci-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px; margin: 0 0 16px; }
  .jci-stat { border-radius: 12px; padding: 14px; background: rgba(0,0,0,.05); }
  .jci-stat b { display: block; font-size: 24px; line-height: 1.2; }
  .jci-stat span { font-size: 13px; }
  .jci-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 18px; border-radius: 10px; border: 1px solid currentColor; background: #111; color: #fff; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; }
  .jci-btn.secondary { background: transparent; color: inherit; }
  .jci-btn--small { min-height: 36px; padding: 6px 14px; font-size: 14px; }
  .jci-accountbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin: 0 0 16px; padding: 10px 14px; border-radius: 12px; background: rgba(0,0,0,.05); font-size: 14px; }
  .jci-btn[disabled] { opacity: .55; cursor: default; }
  .jci-form { display: grid; gap: 14px; }
  .jci-grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; }
  .jci-field { display: grid; gap: 6px; font-weight: 600; font-size: 14px; }
  .jci-field input, .jci-field select, .jci-field textarea { font: inherit; font-weight: 400; min-height: 44px; padding: 10px 12px; border: 1px solid rgba(0,0,0,.35); border-radius: 8px; background: #fff; color: #111; width: 100%; }
  .jci-field textarea { min-height: 110px; }
  .jci-sell input, .jci-sell select, .jci-sell textarea { font-size: 16px !important; }
  @media (max-width: 600px) {
    .jci-sell { padding: 20px 4px 48px; }
    .jci-card { padding: 16px 14px; }
    .jci-form .jci-btn[type=submit] { width: 100%; }
    .jci-terms { max-height: 45vh; }
  }
  .jci-optional { border: 1px solid rgba(0,0,0,.14); border-radius: 12px; padding: 0 14px; }
  .jci-optional summary { display: grid; gap: 2px; padding: 14px 28px 14px 0; cursor: pointer; list-style: none; position: relative; }
  .jci-optional summary::-webkit-details-marker { display: none; }
  .jci-optional summary::after { content: '+'; position: absolute; right: 0; top: 12px; font-size: 22px; line-height: 1; }
  .jci-optional[open] summary::after { content: '\2212'; }
  .jci-optional[open] { padding-bottom: 14px; }
  .jci-optional-title { font-weight: 700; font-size: 17px; }
  .jci-profile-head { display: flex; align-items: center; gap: 14px; }
  .jci-avatar { width: 72px; height: 72px; flex: 0 0 72px; border-radius: 999px; object-fit: cover; }
  .jci-avatar.jci-noimg { display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 700; background: rgba(0,0,0,.08); }
  .jci-check { display: flex; gap: 10px; align-items: flex-start; font-size: 15px; }
  .jci-check input { width: 22px; height: 22px; margin-top: 2px; flex: none; }
  .jci-fieldset { border: 0; padding: 0; margin: 0; display: grid; gap: 14px; }
  .jci-fieldset legend { font-weight: 700; font-size: 17px; padding: 0; margin-bottom: 4px; }
  .jci-hint { font-weight: 400; font-size: 13px; opacity: .75; }
  .jci-tags { display: flex; flex-wrap: wrap; gap: 8px; }
  .jci-tag { display: inline-flex; gap: 8px; align-items: center; padding: 8px 12px; border: 1px solid rgba(0,0,0,.25); border-radius: 999px; font-size: 15px; cursor: pointer; }
  .jci-tag input { width: 18px; height: 18px; margin: 0; }
  .jci-terms { white-space: pre-line; font-size: 14px; max-height: 220px; overflow: auto; padding: 12px; border-radius: 8px; background: rgba(0,0,0,.05); }
  .jci-thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
  .jci-thumbs img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; }
  .jci-thumb { position: relative; }
  .jci-thumb button { position: absolute; top: 4px; right: 4px; width: 32px; height: 32px; border-radius: 999px; border: 0; background: rgba(0,0,0,.7); color: #fff; font-size: 18px; line-height: 1; cursor: pointer; }
  .jci-photo-btn { position: relative; display: flex; align-items: center; justify-content: center; min-height: 64px; padding: 12px; border: 2px dashed rgba(0,0,0,.3); border-radius: 12px; font-weight: 600; cursor: pointer; text-align: center; }
  .jci-grid3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
  .jci-units { display: inline-flex; border: 1px solid rgba(0,0,0,.3); border-radius: 10px; overflow: hidden; }
  .jci-units button { font: inherit; font-size: 15px; min-height: 40px; padding: 6px 14px; border: 0; background: transparent; color: inherit; cursor: pointer; }
  .jci-units button[aria-pressed=true] { background: #111; color: #fff; }
  .jci-photo-btn input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .jci-chips { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 12px; }
  .jci-chip { min-height: 40px; padding: 6px 14px; border-radius: 99px; border: 1px solid rgba(0,0,0,.25); background: transparent; color: inherit; font: inherit; font-size: 14px; cursor: pointer; }
  .jci-chip.on { background: #111; color: #fff; border-color: #111; }
  .jci-items { display: grid; gap: 10px; }
  .jci-item { display: grid; grid-template-columns: 72px 1fr; gap: 12px; align-items: start; border: 1px solid rgba(0,0,0,.12); border-radius: 12px; padding: 12px; }
  .jci-item img, .jci-item .jci-noimg { width: 72px; height: 72px; object-fit: cover; border-radius: 8px; background: rgba(0,0,0,.06); }
  .jci-item h3 { margin: 0 0 2px; font-size: 16px; }
  .jci-item small { display: block; font-size: 13px; opacity: .8; }
  .jci-badge { display: inline-block; font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 6px; margin: 4px 6px 0 0; }
  .jci-badge.waiting { background: #fff4d6; color: #7a4b00; }
  .jci-badge.live { background: #dcfce7; color: #14532d; }
  .jci-badge.sold { background: #dbeafe; color: #1e3a8a; }
  .jci-badge.paid { background: #e5e7eb; color: #1f2937; }
  .jci-badge.declined { background: #fee2e2; color: #7f1d1d; }
  .jci-badge.to_ship { background: #fff4d6; color: #7a4b00; }
  .jci-badge.late { background: #fee2e2; color: #7f1d1d; }
  .jci-badge.shipped { background: #dcfce7; color: #14532d; }
  .jci-badge.cancelled { background: #e5e7eb; color: #1f2937; }
  .jci-ship { margin-top: 10px; display: grid; gap: 10px; }
  .jci-address { white-space: pre-line; padding: 10px 12px; border-radius: 8px; background: rgba(0,0,0,.05); font-size: 15px; }
  .jci-ship .jci-btn { width: 100%; }
  .jci-item.urgent { border-color: #b45309; border-width: 2px; }
  .jci-reason { margin-top: 6px; font-size: 14px; padding: 8px 10px; border-radius: 8px; background: #fef2f2; color: #7f1d1d; }
  .jci-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .jci-link { background: none; border: 0; padding: 8px 0; min-height: 40px; font: inherit; font-size: 14px; text-decoration: underline; color: inherit; cursor: pointer; }
  .jci-alert { padding: 12px 14px; border-radius: 10px; margin: 0 0 16px; font-weight: 600; }
  .jci-alert.error { background: #fee2e2; color: #7f1d1d; }
  .jci-alert.ok { background: #dcfce7; color: #14532d; }
</style>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:ital,wght@0,700;0,800;1,800;1,900&family=Open+Sans:wght@400;600;700&display=swap">
<style>
  /* Store look (from the design chat): purple, pink gradient, Montserrat headings, Open Sans text. */
  .jci-sell { font-family: 'Open Sans', sans-serif; color: #14162b; }
  .jci-sell h1, .jci-sell h2 { font-family: Montserrat, sans-serif; }
  .jci-sell h1 { font-weight: 900; font-style: italic; font-size: 38px; line-height: 1.05; }
  .jci-sell h2 { font-weight: 800; }
  .jci-sell h3 { font-family: Montserrat, sans-serif; font-weight: 800; }
  .jci-card { background: #fff; border: 1px solid #ece9f6; border-radius: 10px; box-shadow: 0 6px 18px rgba(91,47,214,.07); padding: 24px; }
  .jci-btn { border: 0; border-radius: 6px; background: linear-gradient(90deg,#5b2fd6,#e8399a); color: #fff; font-family: Montserrat, sans-serif; font-weight: 700; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; min-height: 48px; padding: 0 22px; }
  .jci-btn.secondary { background: #fff; color: #5b2fd6; box-shadow: inset 0 0 0 2px #5b2fd6; }
  .jci-btn--small { min-height: 36px; padding: 0 14px; font-size: 11px; }
  .jci-link { color: #5b2fd6; font-weight: 600; }
  .jci-accountbar { background: #f3edfd; }
  .jci-field { font-size: 13px; font-weight: 700; }
  .jci-field input, .jci-field select, .jci-field textarea { border: 1.5px solid #d9d3f3; border-radius: 6px; color: #14162b; }
  .jci-field input:focus, .jci-field select:focus, .jci-field textarea:focus { outline: 2px solid #5b2fd6; outline-offset: 1px; border-color: #5b2fd6; }
  .jci-fieldset { padding-top: 16px; border-top: 1px solid #ece9f6; }
  .jci-form > .jci-fieldset:first-child { padding-top: 0; border-top: 0; }
  .jci-fieldset legend, .jci-optional-title { font-family: Montserrat, sans-serif; font-weight: 800; font-size: 16px; }
  .jci-hint { color: #5a5d75; opacity: 1; }
  .jci-muted { color: #5a5d75; opacity: 1; }
  .jci-tag { border: 1.5px solid #d9d3f3; background: #fff; font-weight: 600; font-size: 14px; }
  .jci-tag:has(input:checked) { background: #5b2fd6; border-color: #5b2fd6; color: #fff; }
  .jci-tag input { accent-color: #fff; }
  .jci-check input { accent-color: #5b2fd6; }
  .jci-chip { border: 1.5px solid #d9d3f3; background: #fff; font-weight: 600; font-size: 13px; }
  .jci-chip.on { background: #5b2fd6; border-color: #5b2fd6; color: #fff; }
  .jci-units button[aria-pressed=true] { background: #5b2fd6; }
  .jci-stat { background: #fff; border: 1px solid #ece9f6; border-radius: 10px; padding: 16px 18px; }
  .jci-stat span { font-size: 12px; font-weight: 600; color: #5a5d75; }
  .jci-stat b { font-family: Montserrat, sans-serif; font-weight: 900; font-style: italic; font-size: 28px; color: #5b2fd6; }
  .jci-item { border: 0; border-top: 1px solid #ece9f6; border-radius: 0; padding: 12px 0; }
  .jci-item h3 { font-size: 15px; }
  .jci-item.urgent { border: 2px solid #e8399a; border-radius: 10px; padding: 12px; }
  .jci-item img, .jci-item .jci-noimg { border-radius: 6px; background: #ece6fb; }
  .jci-badge { border-radius: 999px; padding: 4px 10px; }
  .jci-badge.waiting { background: #f3edfd; color: #5b2fd6; }
  .jci-badge.live, .jci-badge.shipped { background: #e5f6ee; color: #137a4a; }
  .jci-badge.to_ship { background: #fff1d6; color: #8a5a00; }
  .jci-badge.sold, .jci-badge.paid { background: #14162b; color: #fff; }
  .jci-badge.declined, .jci-badge.late { background: #fde8ec; color: #b0213e; }
  .jci-alert { border-radius: 8px; font-weight: 400; line-height: 1.5; }
  .jci-alert.error { background: #fff1d6; color: #6b4700; }
  .jci-alert.ok { background: #e5f6ee; color: #0f5f3a; }
  .jci-photo-btn { border-color: #c9bff2; color: #5b2fd6; }
  .jci-avatar.jci-noimg { background: linear-gradient(135deg,#1fa2e8,#5b2fd6,#e8399a); color: #fff; font-family: Montserrat, sans-serif; font-weight: 900; font-style: italic; }
  .jci-shophead { border: 1px solid rgba(0,0,0,.1); border-radius: 14px; overflow: hidden; background: #fff; }
  .jci-cover, .jci-cover:empty { display: block !important; aspect-ratio: 4 / 1; min-height: 90px; background-size: cover; background-repeat: no-repeat; }
  .jci-shophead-body { display: flex; gap: 14px; align-items: flex-end; padding: 0 16px 14px; }
  .jci-shophead-avatar { width: 88px; height: 88px; flex: 0 0 88px; margin-top: -44px; border: 4px solid #fff; box-shadow: 0 2px 8px rgba(0,0,0,.12); background-color: #fff; }
  .jci-shophead-text { display: grid; gap: 4px; padding-top: 10px; min-width: 0; }
  .jci-shophead-name { font-size: 20px; line-height: 1.2; }
  .jci-shophead-bio { margin: 0; font-size: 14px; color: #555; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .jci-shophead-links { display: flex; flex-wrap: wrap; gap: 6px; }
  .jci-shophead-links span { font-size: 12px; font-weight: 700; padding: 3px 10px; border-radius: 999px; background: #f1edfc; color: #5b2fd6; }
  .jci-sticky-preview { position: sticky; top: 8px; z-index: 2; margin-bottom: 16px; }
  .jci-swatches { display: flex; flex-wrap: wrap; gap: 10px; }
  .jci-swatch { width: 44px; height: 44px; border-radius: 999px; border: 3px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.15); cursor: pointer; padding: 0; }
  .jci-swatch.on { box-shadow: 0 0 0 3px #5b2fd6; }
  @media (max-width: 600px) { .jci-cover { aspect-ratio: 5 / 2; } .jci-shophead-avatar { width: 72px; height: 72px; flex-basis: 72px; margin-top: -36px; } }
  .jci-terms { background: #f6f4fc; }
  @media (max-width: 600px) { .jci-sell h1 { font-size: 30px; } .jci-card { padding: 18px 14px; } }
  /* Wide dashboard: tiles across the top, items on the left, the seller's shop on the right. */
  .jci-sell.jci-wide { max-width: 1440px; }
  .jci-stat-ship { background: #fff4dc; border-color: #f5c451; display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
  .jci-stat-ship b { font-style: normal; font-size: 20px; color: #8a5a00; }
  .jci-stat-ship span { color: #6b4a00; }
  .jci-stat-ship .jci-link { color: #8a5a00; padding: 0; min-height: 0; font-weight: 700; font-size: 13px; }
  .jci-dash { display: grid; gap: 16px; }
  .jci-dash-main, .jci-dash-side { display: grid; gap: 16px; align-content: start; }
  .jci-dash .jci-card { margin: 0; }
  .jci-list { padding: 0; overflow: hidden; }
  .jci-list-top { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; padding: 18px 24px; border-bottom: 1px solid #ece9f6; }
  .jci-list-top h2 { margin: 0; font-style: italic; font-weight: 900; }
  .jci-list-top .jci-chips { margin: 0; }
  .jci-list-head { display: none; }
  .jci-list .jci-items { gap: 0; }
  .jci-list .jci-item { row-gap: 2px; padding: 18px 24px; }
  .jci-i-ship .jci-link { min-height: 0; padding: 0; justify-self: start; }
  .jci-list .jci-ship { gap: 4px; }
  .jci-list .jci-shipform { gap: 10px; }
  .jci-list .jci-item:first-child { border-top: 0; }
  .jci-list .jci-item.urgent { border: 0; border-radius: 0; background: #fffaf0; box-shadow: inset 4px 0 0 #e8399a; }
  .jci-list .jci-item > :not(img):not(.jci-noimg) { grid-column: 2; }
  .jci-list .jci-item > img, .jci-list .jci-item > .jci-noimg { grid-row: span 5; }
  .jci-list > .jci-muted { padding: 18px 24px; margin: 0; }
  .jci-i-acts .jci-actions { margin-top: 2px; gap: 4px 14px; }
  .jci-i-acts .jci-link { display: inline-flex; align-items: center; min-height: 36px; padding: 0; line-height: 1.3; }
  .jci-i-acts:empty { display: none; }
  .jci-side-card { padding: 0 24px 24px; overflow: hidden; }
  .jci-side-card .jci-shophead { border: 0; border-radius: 0; margin: 0 -24px; }
  .jci-side-card .jci-shophead-body { flex-direction: column; align-items: flex-start; gap: 0; padding: 0 24px; }
  .jci-side-card .jci-shophead-text { gap: 8px; }
  .jci-side-card .jci-shophead-bio { -webkit-line-clamp: 7; }
  .jci-side-btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 20px; }
  .jci-side-btns .jci-btn { padding: 0 10px; min-height: 42px; font-size: 12px; }
  .jci-side-btns .jci-wide-btn { grid-column: 1 / -1; }
  /* Post / Edit item form: compact, in sections. */
  .jci-postcard { max-width: 1120px; margin: 0 0 20px; }
  .jci-compact { gap: 0; }
  .jci-sec { display: grid; gap: 10px; padding: 16px 0; border-top: 1px solid #ece9f6; }
  .jci-compact > .jci-sec:first-child { border-top: 0; padding-top: 4px; }
  .jci-sec-head h3 { margin: 0 0 2px; font-size: 15px; }
  .jci-sec-head .jci-hint { margin: 0; font-size: 12px; line-height: 1.45; }
  .jci-sec-body { display: grid; gap: 12px; align-content: start; }
  .jci-compact .jci-field { gap: 4px; font-size: 13px; }
  .jci-compact .jci-hint { font-size: 12px; }
  .jci-compact .jci-check { font-size: 14px; }
  .jci-compact .jci-tag { padding: 2px 8px; font-size: 12px; gap: 4px; min-height: 0; line-height: 1.6; }
  .jci-compact .jci-tag input { width: 13px; height: 13px; margin: 0; }
  .jci-compact .jci-tags { gap: 4px; }
  .jci-compact .jci-photo-btn { min-height: 44px; padding: 8px 12px; font-size: 14px; }
  .jci-compact .jci-thumbs { grid-template-columns: repeat(auto-fill, 76px); }
  .jci-compact .jci-thumb button { width: 24px; height: 24px; font-size: 14px; }
  .jci-compact .jci-units button { min-height: 32px; font-size: 13px; padding: 4px 12px; }
  .jci-compact .jci-units { justify-self: start; }
  .jci-cols, .jci-extras, .jci-shiprow { display: grid; gap: 12px; }
  .jci-measures { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px; }
  .jci-compact .jci-actions { padding-top: 16px; border-top: 1px solid #ece9f6; margin-top: 0; }
  @media (min-width: 700px) {
    .jci-sec { grid-template-columns: 160px minmax(0, 1fr); gap: 24px; }
    .jci-cols { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .jci-cols.jci-cols-wide2 { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); }
    .jci-cols.jci-cols3 { grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: end; }
    .jci-extras { grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-flow: row dense; }
    .jci-extras > .jci-span { grid-column: 1 / -1; }
    .jci-shiprow { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1.6fr) minmax(0, .8fr); align-items: end; }
    .jci-sell .jci-compact .jci-field input, .jci-sell .jci-compact .jci-field select, .jci-sell .jci-compact .jci-field textarea, .jci-sell .jci-compact .jci-grid3 input { min-height: 36px; height: auto; padding: 6px 10px; font-size: 14px !important; }
    .jci-sell .jci-compact .jci-field textarea { min-height: 90px; }
    .jci-compact .jci-actions .jci-btn { min-height: 40px; }
  }
  @media (max-width: 600px) {
    .jci-stats { grid-template-columns: 1fr 1fr; }
    .jci-stat-ship { grid-column: 1 / -1; }
    .jci-stat b { font-size: 22px; }
    .jci-side-card { padding: 0 18px 18px; }
    .jci-side-card .jci-shophead { margin: 0 -18px; }
    .jci-side-card .jci-shophead-body { padding: 0 18px; }
    .jci-list .jci-item { padding: 16px 18px; }
    .jci-list-top { padding: 16px 18px; }
  }
  @media (min-width: 1100px) {
    .jci-stats.has-ship { grid-template-columns: 1.35fr repeat(4, minmax(0, 1fr)); }
  }
  @media (min-width: 1240px) {
    .jci-dash { grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
    .jci-dash-side { position: sticky; top: 16px; }
  }
  @media (min-width: 900px) {
    .jci-list-head { display: grid; grid-template-columns: 64px minmax(0, 1.5fr) 156px minmax(0, 1fr) 252px; gap: 16px; padding: 12px 24px; background: #f7f6fb; font-size: 12px; font-weight: 700; color: #5a5d75; }
    .jci-list-head span:last-child { text-align: right; }
    .jci-list .jci-item { grid-template-columns: 64px minmax(0, 1.5fr) 156px minmax(0, 1fr) 252px; gap: 4px 16px; align-items: center; }
    .jci-list .jci-item > :not(img):not(.jci-noimg) { grid-column: auto; }
    .jci-list .jci-item > img, .jci-list .jci-item > .jci-noimg { grid-row: auto; width: 64px; height: 64px; }
    .jci-list .jci-item > * { min-width: 0; }
    .jci-list .jci-item > .jci-i-ship.jci-i-ship { grid-column: 2 / -1; grid-row: 2; }
    .jci-i-acts .jci-actions { justify-content: flex-end; gap: 4px 14px; margin: 0; }
    .jci-list .jci-item > .jci-i-money.jci-i-money:has(+ .jci-i-acts:empty) { grid-column: span 2; }
    .jci-i-status .jci-badge { margin-top: 0; margin-bottom: 4px; }
    .jci-shipform { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1.2fr) auto; align-items: end; gap: 12px; padding: 18px; margin-top: 10px; border: 1px solid #ece9f6; border-radius: 10px; background: #fff; }
    .jci-shipform .jci-btn { width: auto; }
  }
</style>

<div class="jci-sell" id="jci-sell" aria-live="polite">
  <p class="jci-muted">Loading...</p>
</div>

<script>
(function () {
  var root = document.getElementById('jci-sell');
  var config = window.JCI_SELLER_PAGE || {};
  var base = window.location.pathname.replace(/\/$/, '');
  var state = null;
  var notice = null;
  var filter = 'all';
  var showForm = false;
  var editing = null;
  var showProfile = false;
  var profileDraft = null;
  var busy = false;
  var confirmRemove = '';
  var shipForms = {};

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var value = attrs[key];
      if (value === null || value === undefined || value === false) return;
      if (key === 'text') el.textContent = value;
      else if (key.slice(0, 2) === 'on') el.addEventListener(key.slice(2), value);
      else if (value === true) el.setAttribute(key, '');
      else el.setAttribute(key, value);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      el.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return el;
  }

  function money(value) {
    try {
      return new Intl.NumberFormat(undefined, { style: 'currency', currency: (state && state.currencyCode) || 'CAD' }).format(value || 0);
    } catch (e) {
      return '$' + Number(value || 0).toFixed(2);
    }
  }

  function date(value) {
    if (!value) return '';
    var d = new Date(value.length === 10 ? value + 'T00:00:00' : value);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  // Sign-in and sign-out both come back to this page, so a new seller lands
  // straight on the form.
  function loginLink() {
    return '/customer_authentication/login?return_to=' + encodeURIComponent(base);
  }

  function logoutLink() {
    var url = config.logoutUrl || '/account/logout';
    var join = url.indexOf('?') === -1 ? '?' : '&';
    return url + join + 'return_to=' + encodeURIComponent(base) + '&return_url=' + encodeURIComponent(base);
  }

  function renderAccountBar() {
    var c = config.customer || {};
    var who = [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || 'your account';
    return h('div', { class: 'jci-accountbar' }, [
      h('span', { class: 'jci-muted', text: 'Signed in as ' + who }),
      h('a', { class: 'jci-btn secondary jci-btn--small', href: logoutLink(), text: 'Sign out' })
    ]);
  }

  function load() {
    return fetch(base + '?format=json', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json().then(function (body) { if (!res.ok) throw new Error(body.error || 'Could not load.'); return body; }); })
      .then(function (body) { state = body; render(); })
      .catch(function (error) { state = null; notice = { tone: 'error', text: error.message }; render(); });
  }

  function send(body) {
    var isForm = body instanceof FormData;
    return fetch(base, {
      method: 'POST',
      credentials: 'same-origin',
      headers: isForm ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: isForm ? body : JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
        return data;
      });
    });
  }

  function run(task) {
    if (busy) return;
    busy = true;
    notice = null;
    render();
    task()
      .then(function (data) { notice = { tone: 'ok', text: data.message || 'Saved.' }; showForm = false; editing = null; postDraft = null; showProfile = false; profileDraft = null; return load(); })
      .catch(function (error) { notice = { tone: 'error', text: error.message }; })
      .then(function () { busy = false; render(); window.scrollTo({ top: root.offsetTop - 20, behavior: 'smooth' }); });
  }

  // Phone photos are large; shrink them before sending.
  function shrink(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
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

  function field(label, input) {
    return h('label', { class: 'jci-field' }, [label, input]);
  }

  function hinted(text, hint) {
    return hint ? h('span', {}, [text, ' ', h('span', { class: 'jci-hint', text: hint })]) : text;
  }

  // The public shop profile: shop name, a few words, social media. Used on
  // the sign-up form and on "Your profile". Writes into draft as they type.
  function profileFields(d) {
    var plain = { autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' };
    function input(key, attrs) {
      var el = h('input', Object.assign({ name: key, value: d[key] || '' }, attrs || {}));
      el.addEventListener('input', function () { d[key] = el.value; });
      return el;
    }
    function area(key, rows, attrs) {
      var el = h('textarea', Object.assign({ name: key, rows: String(rows) }, attrs || {}));
      el.value = d[key] || '';
      el.addEventListener('input', function () { d[key] = el.value; });
      return el;
    }
    return [
      field(hinted('Shop name', 'the name of your shop page'), input('shopName', { maxlength: '60' })),
      field(hinted('About you', 'what you sell and why buyers should follow you'), area('bio', 4, { maxlength: '600' })),
      h('div', { class: 'jci-grid2' }, [
        field(hinted('Instagram', '@username or link'), input('instagram', plain)),
        field(hinted('TikTok', '@username or link'), input('tiktok', plain))
      ]),
      h('div', { class: 'jci-grid2' }, [
        field(hinted('Facebook', 'name or page link'), input('facebook', plain)),
        field(hinted('YouTube', '@channel or link'), input('youtube', plain))
      ]),
      h('div', { class: 'jci-grid2' }, [
        field(hinted('X', '@username or link'), input('x', plain)),
        field(hinted('Website', 'your own site'), input('website', Object.assign({ inputmode: 'url' }, plain)))
      ]),
      field(hinted('Other places you sell', 'eBay, Marketplace, Poshmark, one per line'), area('otherSites', 2, plain))
    ];
  }

  // Who the seller is and their own shipping and returns policies. Each
  // policy is written here or is a link to where they already have it.
  function policyFields(d) {
    var plain = { autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', inputmode: 'url', maxlength: '500', placeholder: 'https://' };
    function choice(label, options, current, onPick) {
      return h('div', { class: 'jci-units', role: 'group', 'aria-label': label }, options.map(function (o) {
        return h('button', { type: 'button', text: o[1], 'aria-pressed': current === o[0] ? 'true' : 'false', onclick: function () { onPick(o[0]); } });
      }));
    }
    var name = h('input', { name: 'businessName', value: d.businessName || '', maxlength: '120', autocomplete: 'organization', required: d.sellerType === 'business' });
    name.addEventListener('input', function () { d.businessName = name.value; });
    function policy(key, title, tips, optional) {
      var urlKey = key + 'Url';
      var modeKey = key + 'Mode';
      if (!d[modeKey]) d[modeKey] = d[urlKey] && !d[key] ? 'link' : 'write';
      var link = d[modeKey] === 'link';
      var box = link
        ? h('input', Object.assign({ name: urlKey, value: d[urlKey] || '', required: !optional, 'aria-label': 'Link to your ' + title.toLowerCase() }, plain))
        : h('textarea', { name: key, rows: optional ? '3' : '4', minlength: optional ? null : '20', maxlength: '3000', required: !optional, 'aria-label': title });
      if (!link) box.value = d[key] || '';
      box.addEventListener('input', function () { d[link ? urlKey : key] = box.value; });
      return h('div', { class: 'jci-field' }, [
        h('span', { text: title }),
        choice('How to add your ' + title.toLowerCase(), [['write', 'Write it here'], ['link', 'Link to it']], d[modeKey], function (mode) { d[modeKey] = mode; render(); }),
        h('span', { class: 'jci-hint', text: link ? 'The page on your own site or shop that has it.' : tips }),
        box
      ]);
    }
    return h('fieldset', { class: 'jci-fieldset', id: 'jci-policies' }, [
      h('legend', { text: 'Your policies' }),
      h('p', { class: 'jci-hint', style: 'margin:0', text: 'Required. Buyers see these on your shop page and your items, so they know who they are buying from. You can offer more than the store\'s own policies, never less.' }),
      h('div', { class: 'jci-field' }, [
        h('span', { text: 'You sell as' }),
        choice('You sell as', [['private', 'A private person'], ['business', 'A business']], d.sellerType, function (type) { d.sellerType = type; render(); })
      ]),
      d.sellerType === 'business' ? field('Business name', name) : null,
      policy('shippingPolicy', 'Shipping policy', 'How soon you ship, where you ship to, and how you pack.'),
      h('div', { class: 'jci-field' }, [
        h('span', { text: 'Do you take returns if a buyer changes their mind?' }),
        choice('Do you take returns', [['yes', 'Yes'], ['no', 'No returns']], d.returnsAccepted, function (value) { d.returnsAccepted = value; render(); }),
        h('span', { class: 'jci-hint', text: 'Either way, the store\'s own returns policy still covers the buyer.' })
      ]),
      d.returnsAccepted === 'yes' ? h('div', { class: 'jci-grid2' }, [
        h('div', { class: 'jci-field' }, [
          h('span', { text: 'Days to return it, after delivery' }),
          choice('Days to return it', returnDayChoices().map(function (n) { return [String(n), n + ' days']; }), String(d.returnsDays || ''), function (value) { d.returnsDays = value; render(); })
        ]),
        h('div', { class: 'jci-field' }, [
          h('span', { text: 'Who pays for return shipping' }),
          choice('Who pays for return shipping', [['buyer', 'The buyer'], ['seller', 'I pay']], d.returnsPaidBy, function (value) { d.returnsPaidBy = value; render(); })
        ])
      ]) : null,
      policy('returnsPolicy', 'More about returns (optional)', 'Anything else buyers should know, like the condition it has to come back in.', true)
    ]);
  }

  // Returns have to end before the store pays the seller for the sale.
  function returnDayChoices() {
    var wait = Number(state.returnDays) || 0;
    var days = [7, 14, 30].filter(function (n) { return !wait || n <= wait; });
    return days.length ? days : [wait];
  }

  // Only the way they chose is sent: the written policy or the link.
  function policyValues(d) {
    var out = { sellerType: d.sellerType || '', businessName: d.sellerType === 'business' ? d.businessName || '' : '' };
    var takes = d.returnsAccepted === 'yes';
    out.returnsAccepted = d.returnsAccepted || '';
    out.returnsDays = takes ? d.returnsDays || '' : '';
    out.returnsPaidBy = takes ? d.returnsPaidBy || '' : '';
    ['shippingPolicy', 'returnsPolicy'].forEach(function (key) {
      var link = d[key + 'Mode'] === 'link';
      out[key] = link ? '' : d[key] || '';
      out[key + 'Url'] = link ? d[key + 'Url'] || '' : '';
    });
    return out;
  }

  // Opens the profile form at the policies part.
  function openPolicies() {
    showProfile = true; showForm = false; notice = null; render();
    var part = document.getElementById('jci-policies');
    if (part) part.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderSignIn() {
    return h('div', { class: 'jci-card' }, [
      h('h2', { text: 'Sign in to sell' }),
      h('p', { text: 'Enter your email on the next screen and we will send you a 6-digit code. No password, and you do not need Shop. New here? The same screen creates your account.' }),
      h('a', { class: 'jci-btn', href: loginLink(), text: 'Sign in' })
    ]);
  }

  // What the seller has typed so far, so an error doesn't wipe the form.
  var applyDraft = null;

  function renderApply() {
    var c = config.customer || {};
    if (!applyDraft) {
      applyDraft = {
        firstName: c.firstName || '', lastName: c.lastName || '', email: c.email || '', phone: c.phone || '',
        address: c.address || '', city: c.city || '', province: c.province || '', postalCode: c.postalCode || '',
        country: c.country || 'Canada', payoutEmail: c.email || '', categories: [], categoryNote: '', shopName: '', bio: '', instagram: '', tiktok: '', facebook: '', youtube: '', website: '', otherSites: '', agree: false
      };
    }
    var d = applyDraft;
    function input(key, attrs) {
      var el = h('input', Object.assign({ name: key, value: d[key] || '' }, attrs || {}));
      el.addEventListener('input', function () { d[key] = el.value; });
      return el;
    }
    function label(text, hint) {
      return hint ? h('span', {}, [text, ' ', h('span', { class: 'jci-hint', text: hint })]) : text;
    }

    var categoryBoxes = (state.categories || []).map(function (name) {
      var box = h('input', { type: 'checkbox', value: name, checked: d.categories.indexOf(name) !== -1 });
      box.addEventListener('change', function () {
        d.categories = d.categories.filter(function (entry) { return entry !== name; });
        if (box.checked) d.categories.push(name);
      });
      return h('label', { class: 'jci-tag' }, [box, h('span', { text: name })]);
    });
    var agree = h('input', { type: 'checkbox', name: 'agree', checked: d.agree });
    agree.addEventListener('change', function () { d.agree = agree.checked; });

    var form = h('form', {
      class: 'jci-form',
      onsubmit: function (event) {
        event.preventDefault();
        run(function () {
          return send(Object.assign({ operation: 'apply' }, d, policyValues(d))).then(function (data) { applyDraft = null; return data; });
        });
      }
    }, [
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Your shop' }),
        h('p', { class: 'jci-hint', style: 'margin:0', text: 'Shown on the store. Optional, but the more you add the better. It goes on your own shop page in the store so buyers can get to know you and follow you, and it helps us approve you faster. You can add a photo and change all of this later.' })
      ].concat(profileFields(d))),
      policyFields(d),
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Your details' }),
        h('p', { class: 'jci-hint', style: 'margin:0', text: 'Private. Only the store sees these, never buyers.' }),
        h('div', { class: 'jci-grid2' }, [
          field('First name', input('firstName', { autocomplete: 'given-name', required: true })),
          field('Last name', input('lastName', { autocomplete: 'family-name', required: true }))
        ]),
        h('div', { class: 'jci-grid2' }, [
          field('Email', input('email', { type: 'email', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false', required: true })),
          field(label('Phone', 'so we can reach you about a sale'), input('phone', { type: 'tel', inputmode: 'tel', autocomplete: 'tel', required: true }))
        ])
      ]),
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Where you ship from' }),
        h('p', { class: 'jci-hint', style: 'margin:0', text: 'Your full address. It is never shown to buyers.' }),
        field('Street address', input('address', { autocomplete: 'street-address', required: true })),
        h('div', { class: 'jci-grid2' }, [
          field('City', input('city', { autocomplete: 'address-level2', required: true })),
          field('Province or state', input('province', { autocomplete: 'address-level1', required: true }))
        ]),
        h('div', { class: 'jci-grid2' }, [
          field('Postal code', input('postalCode', { autocomplete: 'postal-code', autocapitalize: 'characters', spellcheck: 'false', required: true })),
          field('Country', input('country', { autocomplete: 'country-name', required: true }))
        ])
      ]),
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Getting paid' }),
        field(label('E-Transfer email', 'where your payouts go'), input('payoutEmail', { type: 'email', autocomplete: 'email', autocapitalize: 'off', spellcheck: 'false', required: true }))
      ]),
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'What you sell' }),
        h('div', { class: 'jci-tags' }, categoryBoxes),
        field(label('Tell us more', 'optional'), input('categoryNote')),
      ]),
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Seller rules' }),
        h('div', { class: 'jci-terms', text: state.terms || '' }),
        h('label', { class: 'jci-check' }, [agree, h('span', { text: "I've read and agree to the seller rules." })])
      ]),
      h('div', {}, [h('button', { class: 'jci-btn', type: 'submit', disabled: busy, text: busy ? 'Sending\u2026' : 'Apply to sell' })])
    ]);
    return h('div', { class: 'jci-card' }, [
      h('h2', { text: 'Apply to sell' }),
      h('p', { text: 'Post your items here. The store approves each one, and you ship it when it sells. You get ' + state.sellerShare + '% of the sale price.' }),
      form
    ]);
  }

  // What the seller has picked and typed so far, so an error or a second
  // round of photo picking doesn't lose anything.
  var postDraft = null;

  // Opens the item form filled in with one of the seller's items.
  function startEdit(item) {
    if (busy) return;
    busy = true;
    notice = null;
    render();
    fetch(base + '?format=json&edit=' + encodeURIComponent(item.id), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) { return res.json().then(function (body) { if (!res.ok) throw new Error(body.error || 'Could not open the item.'); return body; }); })
      .then(function (body) {
        var e = body.item;
        editing = e;
        postDraft = {
          files: [], keep: (e.photos || []).slice(), spec: e.spec || {}, colours: e.colours || [], category: e.category, title: e.title, brand: e.brand,
          size: e.size, condition: e.condition, price: e.price, quantity: e.quantity, acceptOffers: e.acceptOffers, description: e.description,
          units: e.units, parcelType: e.parcelType, length: e.length, width: e.width, height: e.height, weight: e.weight
        };
        showForm = true;
      })
      .catch(function (error) { notice = { tone: 'error', text: error.message }; })
      .then(function () { busy = false; render(); window.scrollTo({ top: root.offsetTop - 20, behavior: 'smooth' }); });
  }

  function renderPostForm() {
    if (!postDraft) postDraft = { files: [], keep: [], spec: {}, colours: [], category: '', title: '', brand: '', size: '', condition: '', price: '', quantity: '1', acceptOffers: false, description: '', units: state.imperial ? 'imperial' : 'metric', parcelType: '', length: '', width: '', height: '', weight: '' };
    var d = postDraft;
    var isLive = editing && editing.stage === 'live';
    function keep(el, key) {
      el.value = d[key] || '';
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () { d[key] = el.value; });
      return el;
    }
    var photos = h('input', { type: 'file', name: 'photos', accept: 'image/*', multiple: true, 'aria-label': 'Add photos' });
    var photoLabel = h('span');
    var thumbs = h('div', { class: 'jci-thumbs' });
    var title = keep(h('input', { name: 'title', required: true, maxlength: '120' }), 'title');
    var brand = keep(h('input', { name: 'brand', maxlength: '80', required: true }), 'brand');
    var size = keep(h('input', { name: 'size', maxlength: '40' }), 'size');
    var condition = keep(h('select', { name: 'condition', required: true }, [h('option', { value: '', text: 'Choose\u2026' })].concat(
      state.conditions.map(function (value) { return h('option', { value: value, text: value }); })
    )), 'condition');
    var price = keep(h('input', { name: 'price', type: 'number', min: '1', step: '0.01', inputmode: 'decimal', required: true }), 'price');
    var quantity = keep(h('input', { name: 'quantity', type: 'number', min: '1', max: '99', step: '1', inputmode: 'numeric', required: true }), 'quantity');
    var payout = h('p', { class: 'jci-muted', style: 'margin:0' });
    var description = keep(h('textarea', { name: 'description', maxlength: '2000', rows: '4', required: true }), 'description');
    // One section of the form: a heading (and short note) on the left, its fields on the right.
    function sec(titleText, note, kids) {
      return h('section', { class: 'jci-sec' }, [
        h('div', { class: 'jci-sec-head' }, [h('h3', { text: titleText }), note ? h('p', { class: 'jci-hint', text: note }) : null]),
        h('div', { class: 'jci-sec-body' }, kids)
      ]);
    }
    var category = keep(h('select', { name: 'category', required: true }, [h('option', { value: '', text: 'Choose\u2026' })].concat(
      (state.itemCategories || []).map(function (entry) { return h('option', { value: entry.name, text: entry.name }); })
    )), 'category');
    // The extra questions depend on the kind of item the category is.
    var extras = h('div');
    var sizeField = field('Size', size);
    var photoHint = h('span', { class: 'jci-hint' });
    function kindNow() {
      var match = (state.itemCategories || []).filter(function (entry) { return entry.name === category.value; })[0];
      return match ? match.kind : '';
    }
    function isShown(def) {
      if (!def.when) return true;
      var value = d.spec[def.when.key] || '';
      if (def.when.is) return def.when.is.indexOf(value) !== -1;
      return def.when.not.indexOf(value) === -1;
    }
    function extraInput(def) {
      var unit = d.units === 'imperial' ? 'in' : 'cm';
      var label = def.label + (def.type === 'measure' ? ' (' + unit + ')' : '');
      if (def.type === 'colours') {
        var boxes = def.options.map(function (name) {
          var box = h('input', { type: 'checkbox', value: name, checked: d.colours.indexOf(name) !== -1 });
          box.addEventListener('change', function () {
            d.colours = d.colours.filter(function (entry) { return entry !== name; });
            if (box.checked) {
              if (d.colours.length >= 2) { box.checked = false; return; }
              d.colours.push(name);
            }
          });
          return h('label', { class: 'jci-tag' }, [box, ' ' + name]);
        });
        return h('div', { class: 'jci-field jci-span' }, [h('span', {}, [label, ' ', h('span', { class: 'jci-hint', text: def.hint || '' })]), h('div', { class: 'jci-tags' }, boxes)]);
      }
      var el;
      if (def.options) {
        el = h('select', {}, [h('option', { value: '', text: 'Choose\u2026' })].concat(def.options.map(function (name) { return h('option', { value: name, text: name }); })));
      } else if (def.type === 'textarea') {
        el = h('textarea', { rows: '3', maxlength: String(def.max || 1000) });
      } else if (def.type === 'money' || def.type === 'measure') {
        el = h('input', { type: 'number', min: '0', step: '0.1', inputmode: 'decimal' });
      } else {
        el = h('input', { maxlength: String(def.max || 200) });
      }
      el.value = d.spec[def.key] || '';
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () {
        d.spec[def.key] = el.value;
        if (el.tagName === 'SELECT') renderExtras();
      });
      return h('label', { class: 'jci-field' + (def.type === 'textarea' ? ' jci-span' : '') }, [def.hint ? h('span', {}, [label, ' ', h('span', { class: 'jci-hint', text: def.hint })]) : label, el]);
    }
    function renderExtras() {
      var kind = kindNow();
      extras.textContent = '';
      sizeField.style.display = (state.sizedKinds || []).indexOf(kind) !== -1 ? '' : 'none';
      photoHint.textContent = (state.photoHints || {})[kind || 'other'] || '';
      if (!kind) return;
      var defs = (state.specifics.common || []).concat(state.specifics[kind] || []);
      var measures = defs.filter(function (def) { return def.type === 'measure'; });
      var children = [];
      defs.forEach(function (def) {
        if (def.type === 'measure' || !isShown(def)) return;
        children.push(extraInput(def));
      });
      if (measures.length) {
        children.push(h('div', { class: 'jci-span' }, [
          h('p', { class: 'jci-hint', style: 'margin:4px 0 6px', text: 'Measurements: lay it flat and measure. Fill in at least one.' }),
          h('div', { class: 'jci-measures' }, measures.map(extraInput))
        ]));
      }
      extras.appendChild(h('div', { class: 'jci-extras' }, children));
    }
    category.addEventListener('change', renderExtras);

    var parcelType = keep(h('select', { name: 'parcelType', required: true }, [h('option', { value: '', text: 'Choose\u2026' })].concat(
      (state.parcelTypes || []).map(function (type) { return h('option', { value: type.id, text: type.label }); })
    )), 'parcelType');
    var length = keep(h('input', { name: 'length', type: 'number', min: '1', step: '0.1', inputmode: 'decimal', required: true, 'aria-label': 'Length' }), 'length');
    var width = keep(h('input', { name: 'width', type: 'number', min: '1', step: '0.1', inputmode: 'decimal', required: true, 'aria-label': 'Width' }), 'width');
    var height = keep(h('input', { name: 'height', type: 'number', min: '0.5', step: '0.1', inputmode: 'decimal', required: true, 'aria-label': 'Height' }), 'height');
    var weight = keep(h('input', { name: 'weight', type: 'number', min: '0.01', step: '0.01', inputmode: 'decimal', required: true }), 'weight');
    var sizeLabel = h('span');
    var weightLabel = h('span');

    function round(value) { return String(Math.round(value * 10) / 10); }
    // Box presets fill in the size; sellers can still change it.
    function fillPreset() {
      var preset = (state.parcelTypes || []).filter(function (type) { return type.id === parcelType.value; })[0];
      if (!preset || !preset.lengthCm) return;
      var k = d.units === 'imperial' ? 1 / 2.54 : 1;
      d.length = length.value = round(preset.lengthCm * k);
      d.width = width.value = round(preset.widthCm * k);
      d.height = height.value = round(preset.heightCm * k);
    }
    parcelType.addEventListener('change', fillPreset);
    function unitLabels() {
      var imperial = d.units === 'imperial';
      sizeLabel.textContent = 'Length \u00d7 width \u00d7 height (' + (imperial ? 'inches' : 'cm') + ')';
      weightLabel.textContent = 'Weight, packed (' + (imperial ? 'lb' : 'kg') + ')';
    }
    function unitButton(value, text) {
      var b = h('button', { type: 'button', text: text, 'aria-pressed': d.units === value ? 'true' : 'false' });
      b.addEventListener('click', function () {
        if (d.units === value) return;
        // Convert what's typed so switching units doesn't change the package.
        var toImperial = value === 'imperial';
        [[length, 'length'], [width, 'width'], [height, 'height']].forEach(function (pair) {
          var n = Number(pair[0].value);
          if (n > 0) d[pair[1]] = pair[0].value = round(toImperial ? n / 2.54 : n * 2.54);
        });
        var w = Number(weight.value);
        if (w > 0) d.weight = weight.value = String(Math.round((toImperial ? w * 2.20462 : w / 2.20462) * 100) / 100);
        d.units = value;
        [].forEach.call(b.parentNode.children, function (other) { other.setAttribute('aria-pressed', other === b ? 'true' : 'false'); });
        unitLabels();
        renderExtras();
      });
      return b;
    }
    var units = h('div', { class: 'jci-units', role: 'group', 'aria-label': 'Units' }, [unitButton('metric', 'cm / kg'), unitButton('imperial', 'in / lb')]);
    unitLabels();

    function photoCount() { return d.keep.length + d.files.length; }
    function showPhotos() {
      thumbs.textContent = '';
      d.keep.forEach(function (photo, index) {
        thumbs.appendChild(h('div', { class: 'jci-thumb' }, [
          h('img', { src: photo.url, alt: 'Photo ' + (index + 1) }),
          h('button', { type: 'button', 'aria-label': 'Remove photo ' + (index + 1), text: '\u00d7', onclick: function () { d.keep.splice(index, 1); showPhotos(); } })
        ]));
      });
      d.files.forEach(function (file, index) {
        thumbs.appendChild(h('div', { class: 'jci-thumb' }, [
          h('img', { src: URL.createObjectURL(file), alt: 'Photo ' + (d.keep.length + index + 1) }),
          h('button', { type: 'button', 'aria-label': 'Remove photo ' + (d.keep.length + index + 1), text: '\u00d7', onclick: function () { d.files.splice(index, 1); showPhotos(); } })
        ]));
      });
      var count = photoCount();
      var left = state.maxPhotos - count;
      photoLabel.textContent = count === 0
        ? 'Take or choose photos (up to ' + state.maxPhotos + ')'
        : left > 0 ? 'Add more photos (' + count + ' of ' + state.maxPhotos + ')' : state.maxPhotos + ' photos added';
      photos.disabled = left <= 0;
    }
    photos.addEventListener('change', function () {
      Array.prototype.slice.call(photos.files).forEach(function (file) {
        if (photoCount() < state.maxPhotos) d.files.push(file);
      });
      photos.value = '';
      showPhotos();
    });
    showPhotos();
    function showPayout() {
      var value = Number(price.value);
      payout.textContent = value > 0 ? 'You would get ' + money(value * state.seller.sellerShare / 100) + ' if it sells at ' + money(value) + '.' : '';
    }
    price.addEventListener('input', showPayout);
    showPayout();

    var form = h('form', {
      class: 'jci-form jci-compact',
      onsubmit: function (event) {
        event.preventDefault();
        var files = d.files.slice();
        var kept = d.keep.map(function (photo) { return photo.id; });
        if (photoCount() < state.minPhotos) { notice = { tone: 'error', text: 'Add at least ' + state.minPhotos + ' photos.' }; render(); return; }
        if (photoCount() > state.maxPhotos) { notice = { tone: 'error', text: 'Add up to ' + state.maxPhotos + ' photos.' }; render(); return; }
        var values = {
          category: category.value, title: title.value, brand: brand.value, size: size.value, condition: condition.value, price: price.value, quantity: quantity.value, description: description.value,
          acceptOffers: d.acceptOffers ? 'yes' : '', units: d.units, parcelType: parcelType.value, length: length.value, width: width.value, height: height.value, weight: weight.value
        };
        var kind = kindNow();
        ((state.specifics.common || []).concat(state.specifics[kind] || [])).forEach(function (def) {
          if (def.type !== 'colours') values[def.key] = d.spec[def.key] || '';
        });
        var colours = d.colours.slice();
        run(function () {
          return Promise.all(files.map(shrink)).then(function (blobs) {
            var data = new FormData();
            if (editing) {
              data.append('operation', 'edit');
              data.append('itemId', editing.id);
              kept.forEach(function (id) { data.append('keepPhotos', id); });
            }
            Object.keys(values).forEach(function (key) { data.append(key, values[key]); });
            colours.forEach(function (name) { data.append('colours', name); });
            blobs.forEach(function (blob, index) { data.append('photos', blob, 'photo-' + (index + 1) + '.jpg'); });
            return send(data);
          }).then(function (result) { postDraft = null; return result; });
        });
      }
    }, [
      sec('Photos', null, [
        h('div', { class: 'jci-field' }, [
          h('label', { class: 'jci-photo-btn' }, [photoLabel, photos]),
          photoHint
        ]),
        thumbs
      ]),
      sec('Basics', null, [
        h('div', { class: 'jci-cols jci-cols-wide2' }, [field('Category', category), field('Title', title)]),
        h('div', { class: 'jci-cols' }, [field('Brand or maker', brand), sizeField])
      ]),
      sec('Price & stock', null, [
        h('div', { class: 'jci-cols jci-cols3' }, [
          field('Condition', condition),
          field('Price', price),
          h('label', { class: 'jci-field' }, [
            h('span', {}, [isLive ? 'How many left ' : 'Quantity ', h('span', { class: 'jci-hint', text: isLive ? 'How many you still have to sell.' : 'How many you have, if they are all the same.' })]),
            quantity
          ])
        ]),
        payout,
        h('label', { class: 'jci-check' }, [
          (function () {
            var box = h('input', { type: 'checkbox', name: 'acceptOffers', value: 'yes', checked: d.acceptOffers });
            box.addEventListener('change', function () { d.acceptOffers = box.checked; });
            return box;
          })(),
          h('span', {}, ['Take offers ', h('span', { class: 'jci-hint', text: 'Shoppers can offer a lower price. You accept or decline each one. You can change this later.' })])
        ])
      ]),
      sec('About this item', null, [
        h('label', { class: 'jci-field' }, [
          h('span', {}, ['Description ', h('span', { class: 'jci-hint', text: 'What it is, how it fits or works, its history, and anything a buyer should know.' })]),
          description
        ]),
        extras
      ]),
      sec('Shipping', 'Pack it first, then measure and weigh the package. Shipping is priced from this, so round up if unsure.', [
        units,
        h('div', { class: 'jci-shiprow' }, [
          field('Package', parcelType),
          h('div', { class: 'jci-field' }, [sizeLabel, h('div', { class: 'jci-grid3' }, [length, width, height])]),
          h('label', { class: 'jci-field' }, [weightLabel, weight])
        ])
      ]),
      h('div', { class: 'jci-actions' }, [
        h('button', { class: 'jci-btn', type: 'submit', disabled: busy, text: busy ? 'Saving\u2026 (photos can take a moment)' : !editing ? 'Send for approval' : editing.stage === 'declined' ? 'Save and send again' : 'Save changes' }),
        h('button', { class: 'jci-btn secondary', type: 'button', disabled: busy, text: 'Cancel', onclick: function () { showForm = false; editing = null; postDraft = null; render(); } })
      ])
    ]);
    renderExtras();
    var intro = !editing ? null : h('p', { class: 'jci-muted', text: isLive
      ? 'Changes show on the store as soon as you save. Lower the price and buyers see the old price crossed out.'
      : editing.stage === 'declined' ? 'Fix what the store asked for, then send it again.' : 'It stays waiting for approval with your changes.' });
    return h('div', { class: 'jci-card jci-postcard' }, [h('h2', { text: editing ? 'Edit item' : 'Post an item' }), intro, form]);
  }

  var LABELS = { waiting: 'Waiting for approval', live: 'Live', sold: 'Sold', paid: 'Paid', declined: 'Not approved' };

  function needsShipping(item) {
    return Boolean(item.shipping && (item.shipping.status === 'to_ship' || item.shipping.status === 'late'));
  }

  function shipBadge(item) {
    var s = item.shipping;
    if (!s) return null;
    if (s.status === 'to_ship') return h('span', { class: 'jci-badge to_ship', text: s.shipBy ? 'Ship by ' + date(s.shipBy) : 'Ready to ship' });
    if (s.status === 'late') return h('span', { class: 'jci-badge late', text: 'Late: ship now' });
    if (s.status === 'shipped') return h('span', { class: 'jci-badge shipped', text: 'Shipped' });
    if (s.status === 'cancelled') return h('span', { class: 'jci-badge cancelled', text: 'Order cancelled' });
    return null;
  }

  function renderShipped(item) {
    var s = item.shipping;
    var parts = [];
    if (s.labelUrl) {
      return h('div', { class: 'jci-ship' }, [
        h('strong', { text: 'Your shipping label is ready' }),
        h('small', { text: (s.labelPaidBy === 'seller'
          ? 'The store bought it for you at its shipping rates' + (s.labelCost ? ' ($' + Number(s.labelCost).toFixed(2) + ', taken off your payout)' : '; its cost comes off your payout')
          : 'The store bought it for you, at no cost to you') + '. Print it, tape it on the package and drop it off' + (s.carrier ? ' with ' + s.carrier : '') + '.' }),
        h('a', { class: 'jci-btn', href: s.labelUrl, target: '_blank', rel: 'noopener', text: 'Print my label' }),
        s.tracking ? (s.trackingUrl
          ? h('a', { class: 'jci-link', href: s.trackingUrl, target: '_blank', rel: 'noopener', text: 'Tracking ' + s.tracking })
          : h('small', { text: 'Tracking ' + s.tracking })) : null
      ]);
    }
    if (s.shippedAt) parts.push('Shipped ' + date(s.shippedAt));
    if (s.carrier) parts.push(s.carrier);
    var bits = [h('small', { text: parts.join(' \u00b7 ') })];
    if (s.tracking) {
      bits.push(s.trackingUrl
        ? h('a', { class: 'jci-link', href: s.trackingUrl, target: '_blank', rel: 'noopener', text: 'Tracking ' + s.tracking })
        : h('small', { text: 'Tracking ' + s.tracking }));
    }
    return h('div', { class: 'jci-ship' }, bits);
  }

  function renderShipForm(item) {
    var s = item.shipping;
    var draft = shipForms[item.id] || (shipForms[item.id] = { carrier: '', otherCarrier: '', tracking: '' });
    var carrier = h('select', { required: true, onchange: function (e) { draft.carrier = e.target.value; render(); } },
      [h('option', { value: '', text: 'Choose...' })].concat((state.carriers || []).map(function (name) {
        return h('option', { value: name, text: name, selected: draft.carrier === name });
      })));
    var other = h('input', { type: 'text', autocomplete: 'off', value: draft.otherCarrier, oninput: function (e) { draft.otherCarrier = e.target.value; } });
    var tracking = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', inputmode: 'text', value: draft.tracking, oninput: function (e) { draft.tracking = e.target.value; } });
    var where = s.address && s.address.length
      ? h('div', { class: 'jci-address', text: s.address.join('\n') })
      : h('p', { class: 'jci-hint', style: 'margin:0', text: 'The store will send you the shipping address.' });
    return h('div', { class: 'jci-ship jci-shipform' }, [
      h('div', {}, [
        h('div', { class: 'jci-field' }, [h('span', { text: 'Ship to' }), where]),
        s.orderName ? h('small', { text: 'Order ' + s.orderName + '. Put this number on or in the package.' }) : null
      ]),
      h('label', { class: 'jci-field' }, [h('span', { text: 'Carrier' }), carrier]),
      draft.carrier === 'Other' ? h('label', { class: 'jci-field' }, [h('span', { text: 'Carrier name' }), other]) : null,
      h('label', { class: 'jci-field' }, [h('span', { text: 'Tracking number' }), tracking]),
      h('button', {
        class: 'jci-btn',
        type: 'button',
        disabled: busy,
        text: busy ? 'Saving\u2026' : 'Mark as shipped',
        onclick: function () {
          run(function () {
            return send({ operation: 'ship', itemId: item.id, carrier: draft.carrier, otherCarrier: draft.otherCarrier, tracking: draft.tracking })
              .then(function (data) { delete shipForms[item.id]; return data; });
          });
        }
      })
    ]);
  }

  function renderItem(item) {
    var lines = [money(item.price)];
    if (item.left != null) lines.push(item.left + ' of ' + item.quantity + ' left');
    else if (item.quantity > 1 && (item.stage === 'waiting' || item.stage === 'declined')) lines.push('Quantity ' + item.quantity);
    if (item.unitsSold > 1) lines.push(item.unitsSold + ' sold together');
    if (item.size) lines.push('Size ' + item.size);
    if (item.condition) lines.push(item.condition);
    var detail = [];
    if (item.stage === 'waiting' && item.submittedAt) detail.push('Sent ' + date(item.submittedAt));
    if ((item.stage === 'sold' || item.stage === 'paid') && item.dateSold) detail.push('Sold ' + date(item.dateSold) + ' for ' + money(item.salePrice));
    if (item.stage === 'sold') detail.push('You get ' + money(item.earnings) + ' after delivery');
    if (item.stage === 'live' || item.stage === 'waiting') detail.push(item.acceptOffers ? 'Taking offers' : 'No offers');
    if (item.stage === 'paid') detail.push('You were paid ' + money(item.earnings));

    var actions = [];
    if (item.productUrl) actions.push(h('a', { class: 'jci-link', href: item.productUrl, text: 'View on store' }));
    if (item.canEdit) {
      actions.push(h('button', { class: 'jci-link', type: 'button', disabled: busy, text: item.stage === 'declined' ? 'Fix and send again' : 'Edit', onclick: function () { startEdit(item); } }));
    }
    if (item.stage === 'live' || item.stage === 'waiting') {
      actions.push(h('button', {
        class: 'jci-link',
        type: 'button',
        disabled: busy,
        text: item.acceptOffers ? 'Turn off offers' : 'Take offers',
        onclick: function () { run(function () { return send({ operation: 'offers-setting', itemId: item.id, on: !item.acceptOffers }); }); }
      }));
    }
    if (item.stage === 'waiting' || item.stage === 'declined') {
      var sure = confirmRemove === item.id;
      actions.push(h('button', {
        class: 'jci-link',
        type: 'button',
        disabled: busy,
        text: sure ? 'Tap again to remove' : 'Remove',
        onclick: function () {
          if (!sure) { confirmRemove = item.id; render(); return; }
          confirmRemove = '';
          run(function () { return send({ operation: 'withdraw', itemId: item.id }); });
        }
      }));
    }

    var ship = null;
    if (item.shipping && item.shipping.labelUrl) ship = renderShipped(item);
    else if (needsShipping(item)) ship = renderShipForm(item);
    else if (item.shipping && item.shipping.status === 'shipped') ship = renderShipped(item);

    return h('div', { class: 'jci-item' + (needsShipping(item) ? ' urgent' : '') }, [
      item.photo ? h('img', { src: item.photo, alt: '' }) : h('div', { class: 'jci-noimg' }),
      h('div', { class: 'jci-i-main' }, [
        h('h3', { text: item.title }),
        h('small', { text: lines.join(' \u00b7 ') }),
        item.declineReason ? h('div', { class: 'jci-reason', text: 'Why: ' + item.declineReason }) : null
      ]),
      h('div', { class: 'jci-i-status' }, [
        h('span', { class: 'jci-badge ' + item.stage, text: LABELS[item.stage] || item.stage }),
        shipBadge(item)
      ]),
      h('div', { class: 'jci-i-money' }, detail.map(function (text) { return h('small', { text: text }); })),
      h('div', { class: 'jci-i-acts' }, [actions.length ? h('div', { class: 'jci-actions' }, actions) : null]),
      ship ? h('div', { class: 'jci-i-ship' }, [ship]) : null
    ]);
  }

  // The seller's own page in the store, to share and push.
  // "Your profile": what buyers see on the seller's shop page, and the form
  // to change it.
  // Like Shopify's URL handle box: the end of their shop page link.
  function slugify(value) {
    return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/g, '');
  }
  function withShopLink(fields, d) {
    if (!state.seller || !state.seller.storePath) return fields;
    var base = window.location.host + '/collections/';
    var saved = (state.seller.profile && state.seller.profile.shopHandle) || '';
    var preview = h('p', { class: 'jci-hint', style: 'margin:4px 0 0;word-break:break-all' });
    var box = h('input', { name: 'shopHandle', value: d.shopHandle || '', maxlength: '50', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-describedby': 'jci-link-preview' });
    preview.id = 'jci-link-preview';
    function show() {
      var clean = slugify(box.value);
      preview.textContent = base + (clean || saved);
      if (clean && clean !== saved) preview.textContent += '  (your old link will send people here)';
    }
    box.addEventListener('input', function () { d.shopHandle = box.value; show(); });
    box.addEventListener('blur', function () { var clean = slugify(box.value); if (clean) { box.value = clean; d.shopHandle = clean; show(); } });
    var useName = h('button', { class: 'jci-link', type: 'button', text: 'Use my shop name', onclick: function () {
      var clean = slugify(d.shopName);
      if (clean) { box.value = clean; d.shopHandle = clean; show(); }
    } });
    show();
    var linkField = h('label', { class: 'jci-field' }, [
      h('span', {}, ['Shop link ', h('span', { class: 'jci-hint', text: 'letters, numbers and dashes' })]),
      box,
      preview,
      h('div', { class: 'jci-actions', style: 'margin-top:4px' }, [useName])
    ]);
    return [fields[0], linkField].concat(fields.slice(1));
  }

  // The banner colours, shown when there is no cover photo. The store's
  // shop page uses the same ones.
  var BANNERS = [
    ['brand', 'Store colours', 'linear-gradient(120deg,#1fa2e8,#5b2fd6 55%,#e8399a)'],
    ['ocean', 'Ocean', 'linear-gradient(120deg,#0ea5e9,#2563eb)'],
    ['berry', 'Berry', 'linear-gradient(120deg,#9333ea,#db2777)'],
    ['sunset', 'Sunset', 'linear-gradient(120deg,#f59e0b,#e11d48)'],
    ['forest', 'Forest', 'linear-gradient(120deg,#16a34a,#0f766e)'],
    ['night', 'Night', 'linear-gradient(120deg,#1e293b,#4338ca)']
  ];
  var FOCUS = { top: 'center top', center: 'center center', bottom: 'center bottom' };
  function bannerBackground(theme) {
    var match = BANNERS.filter(function (b) { return b[0] === theme; })[0] || BANNERS[0];
    return match[2];
  }

  // What their shop page header looks like, the way buyers see it.
  // d: the profile, or the draft being edited.
  function shopHeader(d, cover, photo) {
    var banner = h('div', { class: 'jci-cover' });
    if (cover) {
      banner.style.backgroundImage = 'url("' + cover + '")';
      banner.style.backgroundPosition = FOCUS[d.coverFocus] || FOCUS.center;
    } else {
      banner.style.background = bannerBackground(d.bannerTheme);
    }
    var links = ['instagram', 'tiktok', 'facebook', 'youtube', 'x', 'website'].filter(function (key) { return String(d[key] || '').trim(); });
    var names = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', youtube: 'YouTube', x: 'X', website: 'Website' };
    return h('div', { class: 'jci-shophead' }, [
      banner,
      h('div', { class: 'jci-shophead-body' }, [
        photo ? h('img', { class: 'jci-avatar jci-shophead-avatar', src: photo, alt: '' }) : h('div', { class: 'jci-avatar jci-noimg jci-shophead-avatar', text: String(d.shopName || state.seller.firstName || '?').slice(0, 1) }),
        h('div', { class: 'jci-shophead-text' }, [
          h('strong', { class: 'jci-shophead-name', text: d.shopName || 'Your shop name' }),
          d.bio ? h('p', { class: 'jci-shophead-bio', text: d.bio }) : null,
          links.length ? h('div', { class: 'jci-shophead-links' }, links.map(function (key) { return h('span', { text: names[key] }); })) : null
        ])
      ])
    ]);
  }

  function renderProfileCard() {
    var p = (state.seller && state.seller.profile) || {};
    if (!showProfile) {
      var socials = ['instagram', 'tiktok', 'facebook', 'youtube', 'x', 'website'].filter(function (key) { return p[key]; }).length;
      var missing = [];
      if (!p.coverUrl) missing.push('a cover photo');
      if (!p.photoUrl) missing.push('a profile photo');
      if (!p.bio) missing.push('a few words about you');
      if (!socials) missing.push('your social media');
      var shopButtons = renderShopCard() || [];
      return h('div', { class: 'jci-card jci-side-card' }, [
        shopHeader(p, p.coverUrl, p.photoUrl),
        h('div', { class: 'jci-side-btns' }, shopButtons.concat([
          h('button', { class: 'jci-btn secondary jci-wide-btn', type: 'button', text: 'Edit my profile', onclick: function () { showProfile = true; notice = null; render(); window.scrollTo({ top: root.offsetTop - 20, behavior: 'smooth' }); } })
        ])),
        h('p', { class: 'jci-muted', style: 'margin:12px 0 0;font-size:14px', text: missing.length ? 'Add ' + missing.join(', ') + ' to make it yours.' : 'This is the top of your shop page.' }),
        shopButtons.length ? h('p', { class: 'jci-muted', style: 'margin:8px 0 0;font-size:14px', text: 'All your live items are on your own page in the store. Share the link on your socials so people can shop your items.' }) : null
      ]);
    }

    if (!profileDraft) profileDraft = Object.assign({ photo: null, removePhoto: false, cover: null, removeCover: false }, p, { coverFocus: p.coverFocus || 'center', bannerTheme: p.bannerTheme || 'brand' });
    var d = profileDraft;
    function photoNow() { return d.photo ? URL.createObjectURL(d.photo) : (d.removePhoto ? '' : d.photoUrl); }
    function coverNow() { return d.cover ? URL.createObjectURL(d.cover) : (d.removeCover ? '' : d.coverUrl); }
    var previewBox = h('div');
    function paint() { previewBox.textContent = ''; previewBox.appendChild(shopHeader(d, coverNow(), photoNow())); }

    function fileButton(label, onFile) {
      var input = h('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0;cursor:pointer' });
      input.addEventListener('change', function () { if (input.files && input.files[0]) onFile(input.files[0]); });
      return h('label', { class: 'jci-photo-btn', style: 'min-height:44px' }, [label, input]);
    }
    var hasCover = Boolean(coverNow());
    var coverTools = [
      fileButton(hasCover ? 'Change cover photo' : 'Add a cover photo', function (file) { d.cover = file; d.removeCover = false; render(); }),
      hasCover ? h('button', { class: 'jci-link', type: 'button', text: 'Remove cover', onclick: function () { d.cover = null; d.removeCover = true; render(); } }) : null
    ];
    var focusButtons = hasCover ? h('div', { class: 'jci-field' }, [
      h('span', {}, ['Show which part ', h('span', { class: 'jci-hint', text: 'the banner is wide, so the top or bottom of tall photos is cut off' })]),
      h('div', { class: 'jci-units', role: 'group', 'aria-label': 'Cover position' }, ['top', 'center', 'bottom'].map(function (key) {
        return h('button', { type: 'button', text: key === 'top' ? 'Top' : key === 'center' ? 'Middle' : 'Bottom', 'aria-pressed': d.coverFocus === key ? 'true' : 'false', onclick: function () { d.coverFocus = key; render(); } });
      }))
    ]) : null;
    var swatches = h('div', { class: 'jci-field' }, [
      h('span', {}, ['Banner colour ', h('span', { class: 'jci-hint', text: hasCover ? 'shown if you remove the cover photo' : 'shown when there is no cover photo' })]),
      h('div', { class: 'jci-swatches', role: 'radiogroup', 'aria-label': 'Banner colour' }, BANNERS.map(function (b) {
        var on = d.bannerTheme === b[0];
        var sw = h('button', { type: 'button', class: 'jci-swatch' + (on ? ' on' : ''), role: 'radio', 'aria-checked': on ? 'true' : 'false', 'aria-label': b[1], title: b[1], onclick: function () { d.bannerTheme = b[0]; render(); } });
        sw.style.background = b[2];
        return sw;
      }))
    ]);
    var hasPhoto = Boolean(photoNow());

    var form = h('form', {
      class: 'jci-form',
      oninput: paint,
      onsubmit: function (event) {
        event.preventDefault();
        run(function () {
          var data = new FormData();
          data.append('operation', 'profile');
          ['shopName', 'bio', 'instagram', 'tiktok', 'facebook', 'youtube', 'x', 'website', 'otherSites', 'coverFocus', 'bannerTheme'].forEach(function (key) { data.append(key, d[key] || ''); });
          var policies = policyValues(d);
          Object.keys(policies).forEach(function (key) { data.append(key, policies[key]); });
          if (state.seller.storePath) data.append('shopHandle', d.shopHandle || '');
          if (d.photo) data.append('photo', d.photo, d.photo.name || 'profile.jpg');
          if (d.removePhoto) data.append('removePhoto', 'true');
          if (d.cover) data.append('cover', d.cover, d.cover.name || 'cover.jpg');
          if (d.removeCover) data.append('removeCover', 'true');
          return send(data);
        });
      }
    }, [
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Cover photo' }),
        h('div', { class: 'jci-actions', style: 'margin:0' }, coverTools),
        h('p', { class: 'jci-hint', style: 'margin:0', text: 'A wide photo works best: 1600 × 400 or bigger. Your items, your space, or your logo.' }),
        focusButtons,
        swatches
      ]),
      h('fieldset', { class: 'jci-fieldset' }, [
        h('legend', { text: 'Profile photo' }),
        h('div', { class: 'jci-actions', style: 'margin:0' }, [
          fileButton(hasPhoto ? 'Change photo' : 'Add a photo', function (file) { d.photo = file; d.removePhoto = false; render(); }),
          hasPhoto ? h('button', { class: 'jci-link', type: 'button', text: 'Remove photo', onclick: function () { d.photo = null; d.removePhoto = true; render(); } }) : null
        ]),
        h('p', { class: 'jci-hint', style: 'margin:0', text: 'You or your logo. It sits in the circle on your banner.' })
      ])
    ].concat(withShopLink(profileFields(d), d)).concat([
      policyFields(d),
      h('div', { class: 'jci-actions' }, [
        h('button', { class: 'jci-btn', type: 'submit', disabled: busy, text: busy ? 'Saving…' : 'Save profile' }),
        h('button', { class: 'jci-btn secondary', type: 'button', disabled: busy, text: 'Cancel', onclick: function () { showProfile = false; profileDraft = null; render(); } })
      ])
    ]));
    paint();
    return h('div', { class: 'jci-card' }, [
      h('h2', { text: 'Edit my profile' }),
      h('p', { class: 'jci-muted', text: 'This is the top of your shop page. It changes here as you type. Your email, phone and address are never shown.' }),
      h('div', { class: 'jci-sticky-preview' }, [previewBox]),
      form
    ]);
  }

  function renderShopCard() {
    var path = state.seller && state.seller.storePath;
    if (!path) return null;
    var url = window.location.origin + path;
    // Copies the link, like a Share button in a seller dashboard.
    function copyText(text) {
      if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
      return new Promise(function (resolve, reject) {
        var box = document.createElement('textarea');
        box.value = text;
        box.setAttribute('readonly', '');
        box.style.position = 'fixed';
        box.style.opacity = '0';
        document.body.appendChild(box);
        box.select();
        var ok = false;
        try { ok = document.execCommand('copy'); } catch (error) { ok = false; }
        document.body.removeChild(box);
        if (ok) resolve(); else reject(new Error('copy failed'));
      });
    }
    var shareButton = h('button', { class: 'jci-btn', type: 'button', text: 'Share my shop' });
    shareButton.addEventListener('click', function () {
      copyText(url).then(function () {
        shareButton.textContent = '\u2713 Link copied';
      }, function () {
        shareButton.textContent = url;
      }).then(function () {
        setTimeout(function () { shareButton.textContent = 'Share my shop'; }, 2000);
      });
    });
    return [h('a', { class: 'jci-btn secondary', href: path, text: 'See my shop' }), shareButton];
  }

  // Offers shoppers made on this seller's items. Waiting ones first, with
  // Accept and Decline; the last few answered ones below.
  function renderOffers() {
    var offers = state.offers || [];
    if (!offers.length) return null;
    var waiting = offers.filter(function (o) { return o.status === 'pending'; });
    var answered = offers.filter(function (o) { return o.status !== 'pending'; }).slice(0, 5);
    var labels = { accepted: 'Accepted, waiting for the buyer to pay', declined: 'Declined', closed: 'Closed, the item sold' };
    function row(o) {
      return h('div', { class: 'jci-item' }, [
        o.photo ? h('img', { src: o.photo, alt: '' }) : h('span', { class: 'jci-noimg' }),
        h('div', {}, [
          h('h3', { text: o.title || 'Your item' }),
          h('small', { text: o.buyer + ' offered ' + money(o.amount) + ' (your price ' + money(o.price) + '). You would get ' + money(o.earnings) + '.' }),
          o.note ? h('small', { text: '"' + o.note + '"' }) : null,
          o.status === 'pending'
            ? h('div', { class: 'jci-actions' }, [
                h('button', { class: 'jci-btn jci-btn--small', type: 'button', disabled: busy, text: 'Accept', onclick: function () { run(function () { return send({ operation: 'offer-accept', offerId: o.id }); }); } }),
                h('button', { class: 'jci-btn secondary jci-btn--small', type: 'button', disabled: busy, text: 'Decline', onclick: function () { run(function () { return send({ operation: 'offer-decline', offerId: o.id }); }); } })
              ])
            : h('span', { class: 'jci-badge ' + (o.status === 'accepted' ? 'live' : 'paid'), text: labels[o.status] || o.status })
        ])
      ]);
    }
    return h('div', { class: 'jci-card' }, [
      h('h2', { text: waiting.length ? 'Offers waiting for you (' + waiting.length + ')' : 'Offers' }),
      waiting.length ? h('p', { class: 'jci-hint', text: 'If you accept, the buyer gets a checkout link at that price and the item is held for them for 48 hours.' }) : null,
      h('div', { class: 'jci-items' }, waiting.concat(answered).map(row))
    ]);
  }

  // Questions shoppers asked about this seller's items. Unanswered first,
  // each with an answer box and a "Show on item page" tick.
  var answerDrafts = {};
  function renderQuestions() {
    var questions = state.questions || [];
    if (!questions.length) return null;
    var waiting = questions.filter(function (q) { return q.status !== 'answered'; });
    var answered = questions.filter(function (q) { return q.status === 'answered'; }).slice(0, 5);
    function row(q) {
      var draft = answerDrafts[q.id] || (answerDrafts[q.id] = { text: q.answer || '', show: Boolean(q.isPublic), open: q.status !== 'answered' });
      var parts = [
        h('h3', { text: q.title || 'Your item' }),
        h('small', { text: q.buyer + ' asked: "' + q.question + '"' })
      ];
      if (q.status === 'answered' && !draft.open) {
        parts.push(h('small', { text: 'You answered: "' + q.answer + '"' }));
        parts.push(h('span', { class: 'jci-badge ' + (q.isPublic ? 'live' : 'paid'), text: q.isPublic ? 'Shown on the item page' : 'Private' }));
        parts.push(h('div', { class: 'jci-actions' }, [
          h('button', { class: 'jci-btn secondary jci-btn--small', type: 'button', text: 'Edit answer', onclick: function () { draft.open = true; render(); } })
        ]));
      } else {
        var box = h('textarea', { rows: '3', maxlength: '1000', 'aria-label': 'Your answer' });
        box.value = draft.text;
        box.addEventListener('input', function () { draft.text = box.value; });
        parts.push(box);
        if (q.privateOnly) {
          parts.push(h('small', { class: 'jci-hint', text: 'Questions about price or meeting up stay private.' }));
        } else {
          var tick = h('input', { type: 'checkbox', checked: draft.show });
          tick.addEventListener('change', function () { draft.show = tick.checked; });
          parts.push(h('label', { class: 'jci-check' }, [tick, h('span', { text: 'Show on item page (without the buyer\'s name)' })]));
        }
        parts.push(h('div', { class: 'jci-actions' }, [
          h('button', { class: 'jci-btn jci-btn--small', type: 'button', disabled: busy, text: q.status === 'answered' ? 'Save answer' : 'Send answer', onclick: function () {
            run(function () {
              return send({ operation: 'question-answer', questionId: q.id, answer: draft.text, showPublic: !q.privateOnly && draft.show })
                .then(function (result) { draft.open = false; return result; });
            });
          } })
        ]));
      }
      return h('div', { class: 'jci-item' }, [
        q.photo ? h('img', { src: q.photo, alt: '' }) : h('span', { class: 'jci-noimg' }),
        h('div', {}, parts)
      ]);
    }
    return h('div', { class: 'jci-card' }, [
      h('h2', { text: waiting.length ? 'Questions waiting for you (' + waiting.length + ')' : 'Questions' }),
      h('p', { class: 'jci-hint', text: 'Answers go to the buyer through the store. Please leave out emails, phone numbers and links.' }),
      h('div', { class: 'jci-items' }, waiting.concat(answered).map(row))
    ]);
  }

  function renderDashboard() {
    var t = state.totals;
    var missing = state.seller.policiesMissing || [];
    var stats = h('div', { class: 'jci-stats' }, [
      h('div', { class: 'jci-stat' }, [h('span', { text: 'Owed to you' }), h('b', { text: money(t.owed) })]),
      h('div', { class: 'jci-stat' }, [h('span', { text: 'Paid so far' }), h('b', { text: money(t.paid) })]),
      h('div', { class: 'jci-stat' }, [h('span', { text: 'Live' }), h('b', { text: String(t.live) })]),
      h('div', { class: 'jci-stat' }, [h('span', { text: 'Waiting for approval' }), h('b', { text: String(t.waiting) })])
    ]);
    var counts = { all: state.items.length, ship: 0, live: 0, waiting: 0, sold: 0, declined: 0 };
    state.items.forEach(function (item) {
      var key = item.stage === 'paid' ? 'sold' : item.stage;
      if (counts[key] !== undefined) counts[key] += 1;
      if (needsShipping(item)) counts.ship += 1;
    });
    var chipDefs = [['all', 'All'], ['live', 'Live'], ['waiting', 'Waiting'], ['sold', 'Sold'], ['declined', 'Not approved']];
    if (counts.ship) chipDefs.splice(1, 0, ['ship', 'To ship']);
    if (filter === 'ship' && !counts.ship) filter = 'all';
    var chips = h('div', { class: 'jci-chips', role: 'group', 'aria-label': 'Show items' }, chipDefs.map(function (def) {
      return h('button', {
        type: 'button',
        class: 'jci-chip' + (filter === def[0] ? ' on' : ''),
        'aria-pressed': filter === def[0] ? 'true' : 'false',
        text: def[1] + ' ' + counts[def[0]],
        onclick: function () { filter = def[0]; render(); }
      });
    }));
    var shown = state.items.filter(function (item) {
      if (filter === 'all') return true;
      if (filter === 'sold') return item.stage === 'sold' || item.stage === 'paid';
      if (filter === 'ship') return needsShipping(item);
      return item.stage === filter;
    }).sort(function (a, b) { return (needsShipping(b) ? 1 : 0) - (needsShipping(a) ? 1 : 0); });
    // Sold items to ship: the first tile, with the earliest ship-by date.
    if (counts.ship) {
      var shipBy = state.items.filter(needsShipping).map(function (item) { return item.shipping.shipBy; }).filter(Boolean).sort()[0];
      stats.classList.add('has-ship');
      stats.insertBefore(h('div', { class: 'jci-stat jci-stat-ship', role: 'status' }, [
        h('b', { text: counts.ship === 1 ? '1 sold item to ship' : counts.ship + ' sold items to ship' }),
        h('span', {}, [
          shipBy ? 'Ship by ' + date(shipBy) + ' \u00b7 ' : '',
          h('button', { class: 'jci-link', type: 'button', text: 'Ship it now \u203a', onclick: function () {
            filter = 'ship'; render();
            var list = document.getElementById('jci-list');
            if (list) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } })
        ])
      ]), stats.firstChild);
    }
    var list = h('div', { class: 'jci-card jci-list', id: 'jci-list' }, [
      h('div', { class: 'jci-list-top' }, [h('h2', { text: 'Your items' }), chips]),
      shown.length ? h('div', { class: 'jci-list-head', 'aria-hidden': 'true' }, [h('span'), h('span', { text: 'Item' }), h('span', { text: 'Status' }), h('span', { text: 'Money' }), h('span', { text: 'Actions' })]) : null,
      shown.length
        ? h('div', { class: 'jci-items' }, shown.map(renderItem))
        : h('p', { class: 'jci-muted', text: state.items.length ? 'Nothing here yet.' : 'You have not posted anything yet. Tap "Post an item" to start.' })
    ]);
    return h('div', {}, [
      h('div', { class: 'jci-row', style: 'margin:0 0 16px' }, [
        h('h2', { text: 'Hi, ' + (state.seller.firstName || 'there'), style: 'margin:0' }),
        showForm ? null : h('button', { class: 'jci-btn', type: 'button', text: '+ Post an item', onclick: function () { if (missing.length) { openPolicies(); return; } showForm = true; editing = null; postDraft = null; notice = null; render(); } })
      ]),
      missing.length && !showProfile ? h('div', { class: 'jci-alert error', role: 'status' }, [
        h('b', { text: 'Add your policies to keep selling' }),
        h('p', { style: 'margin:4px 0 10px', text: 'Every seller now has to tell buyers how they ship and whether they take returns. Your live items stay up. You need these before you post a new one.' }),
        h('button', { class: 'jci-btn jci-btn--small', type: 'button', text: 'Add my policies', onclick: openPolicies })
      ]) : null,
      showForm ? renderPostForm() : null,
      showProfile ? renderProfileCard() : null,
      stats,
      h('div', { class: 'jci-dash' }, [
        h('div', { class: 'jci-dash-main' }, [renderOffers(), renderQuestions(), list]),
        showProfile ? null : h('div', { class: 'jci-dash-side' }, [renderProfileCard()])
      ])
    ]);
  }

  function render() {
    root.textContent = '';
    root.classList.remove('jci-wide');
    root.appendChild(h('h1', { text: 'Sell with us' }));
    if (state && state.shopName) root.appendChild(h('p', { class: 'jci-muted', text: 'Post your items on ' + state.shopName + '. You ship them when they sell.' }));
    if (notice) root.appendChild(h('div', { class: 'jci-alert ' + notice.tone, role: notice.tone === 'error' ? 'alert' : 'status', text: notice.text }));
    if (!state) return;
    if (!state.enabled && !(state.seller && state.seller.status === 'approved')) {
      root.appendChild(h('div', { class: 'jci-card' }, [h('p', { text: 'This store is not taking new sellers right now. Check back soon.', style: 'margin:0' })]));
      return;
    }
    if (!state.signedIn) { root.appendChild(renderSignIn()); return; }
    root.appendChild(renderAccountBar());
    if (!state.seller) { root.appendChild(renderApply()); return; }
    if (state.seller.status === 'pending') {
      root.appendChild(h('div', { class: 'jci-card' }, [h('h2', { text: 'Thanks for applying' }), h('p', { text: 'The store will review your application. Check back here soon.', style: 'margin:0' })]));
      return;
    }
    if (state.seller.status !== 'approved') {
      root.appendChild(h('div', { class: 'jci-card' }, [h('p', { text: 'Your seller account is not active. Contact the store if you have questions.', style: 'margin:0' })]));
      return;
    }
    root.classList.add('jci-wide');
    root.appendChild(renderDashboard());
  }

  load();
})();
</script>
{% endraw %}
`;
