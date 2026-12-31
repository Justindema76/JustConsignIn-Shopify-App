// The server sits behind Render's https proxy, so it sees its own address as
// http and would turn away every form the app sends itself ("Bad Request").
// Forms from the app's own address are allowed here.
const own = [process.env.SHOPIFY_APP_URL]
  .filter((url) => /^https:\/\//.test(url || ''))
  .map((url) => new URL(url).host);

export default {
  allowedActionOrigins: [...new Set(['app.justconsignin.com', ...own])],
};
