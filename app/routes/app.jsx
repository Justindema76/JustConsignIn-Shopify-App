import { ensureOrderWebhook } from '../order-sync.server';
import {
  useEffect,
  useState,
} from "react";

import {
  Outlet,
  useLoaderData,
  useLocation,
  useRouteError,
} from "react-router";
import AppNavigation from "../components/consignment/AppNavigation";

// The pages with their own address, for the app menu on each.
const ROUTE_VIEWS = {
  "/app/seller-orders": "sellerOrders",
  "/app/offers": "offers",
  "/app/questions": "questions",
  "/app/menu": "storeMenu",
  "/app/social": "social",
  "/app/plans": "plans",
  "/app/settings": "settings",
};

import {
  boundary,
} from "@shopify/shopify-app-react-router/server";

import {
  AppProvider,
} from "@shopify/shopify-app-react-router/react";

import {
  authenticate,
} from "../shopify.server";

import {
  ensureMetaobjectsInstalled,
} from "../metaobjects.server";


export const loader = async ({
  request,
}) => {
  const {
    admin,
    session,
  } =
    await authenticate.admin(
      request,
    );

  const setup =
    await ensureMetaobjectsInstalled(
      admin,
      session.shop,
    );

  await ensureOrderWebhook(admin, session.shop);

  if (!setup.ok) {
    console.warn(
      `Metaobject setup skipped for ${session.shop}:`,
      setup.errors,
    );
  }

  // eslint-disable-next-line no-undef
  return {
    apiKey:
      process.env
        .SHOPIFY_API_KEY ||
      "",
  };
};


const THEME_STORAGE_KEY =
  "justconsignin-theme";


function isThemePreference(
  value,
) {
  return (
    value === "system" ||
    value === "light" ||
    value === "dark"
  );
}


export default function App() {
  const {
    apiKey,
  } = useLoaderData();
  const location = useLocation();
  const routeView = ROUTE_VIEWS[location.pathname.replace(/\/$/, "")];

  const [
    theme,
    setTheme,
  ] = useState(
    "system",
  );

  const [
    themeReady,
    setThemeReady,
  ] = useState(false);

  const [
    resolvedTheme,
    setResolvedTheme,
  ] = useState("light");


  useEffect(() => {
    const savedTheme =
      window.localStorage.getItem(
        THEME_STORAGE_KEY,
      );

    if (
      isThemePreference(
        savedTheme,
      )
    ) {
      setTheme(
        savedTheme,
      );
    }

    setThemeReady(true);
  }, []);


  useEffect(() => {
    if (!themeReady) {
      return undefined;
    }

    window.localStorage.setItem(
      THEME_STORAGE_KEY,
      theme,
    );

    const systemTheme =
      window.matchMedia(
        "(prefers-color-scheme: dark)",
      );


    function applyTheme() {
      const nextResolvedTheme =
        theme === "system"
          ? systemTheme.matches
            ? "dark"
            : "light"
          : theme;

      document.documentElement
        .dataset
        .consignmentTheme =
        nextResolvedTheme;

      setResolvedTheme(
        nextResolvedTheme,
      );
    }


    applyTheme();


    if (
      theme === "system"
    ) {
      systemTheme.addEventListener(
        "change",
        applyTheme,
      );
    }


    return () => {
      systemTheme.removeEventListener(
        "change",
        applyTheme,
      );
    };
  }, [
    theme,
    themeReady,
  ]);


  return (
    <AppProvider
      embedded
      apiKey={apiKey}
    >

      <s-app-nav>
        {/* Home is hidden in Shopify's sidebar; it stops every /app page from lighting up Approve. */}
        <s-link href="/app" rel="home">Home</s-link>
        <s-link href="/app?view=approvals">Approve</s-link>
        <s-link href="/app/seller-orders">Seller orders</s-link>
        <s-link href="/app/offers">Offers</s-link>
        <s-link href="/app/questions">Questions</s-link>
        <s-link href="/app/menu">Store menu</s-link>
        <s-link href="/app/social">Social Media</s-link>
        <s-link href="/app/plans">Pricing</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>

      {routeView && (
        <div className="consignment jc-route-nav">
          <AppNavigation view={routeView} />
        </div>
      )}

      <Outlet
        context={{
          theme,
          setTheme,
          resolvedTheme,
        }}
      />


      <style>{`

        .tier1-hidden-create-choice {
          display: flex !important;
        }

        .tier1-shopify-save {
          display: none !important;
        }

      `}</style>

    </AppProvider>
  );
}


export function ErrorBoundary() {
  return boundary.error(
    useRouteError(),
  );
}


export const headers = (
  headersArgs,
) => {
  return boundary.headers(
    headersArgs,
  );
};
