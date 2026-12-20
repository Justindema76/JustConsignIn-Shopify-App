import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        {/* When the app reloads itself (after an update), the address can lose
            the store details Shopify adds, and the page can't load. Remember
            them in this tab and put them back. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var u=new URL(location.href),p=u.searchParams,k='jc-embed',r='jc-embed-retry';
if(p.get('shop')&&p.get('host')){sessionStorage.setItem(k,JSON.stringify({shop:p.get('shop'),host:p.get('host')}));sessionStorage.removeItem(r);return;}
if(window.top===window||u.pathname.indexOf('/app')!==0)return;
var s=JSON.parse(sessionStorage.getItem(k)||'null');if(!s||sessionStorage.getItem(r)===u.pathname)return;
sessionStorage.setItem(r,u.pathname);p.set('shop',s.shop);p.set('host',s.host);p.set('embedded','1');location.replace(u.toString());}catch(e){}})();`,
          }}
        />
        <Meta />
        <Links />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
