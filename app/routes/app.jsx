import { ensureOrderWebhook } from '../order-sync.server';
import { useEffect } from "react";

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
  "/app/appointments": "appointments",
  "/app/settings": "settings",
  "/app/settings/plans": "settings",
  "/app/settings/menu": "settings",
  "/app/settings/social": "settings",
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


export default function App() {
  const {
    apiKey,
  } = useLoaderData();
  const location = useLocation();
  const routeView = ROUTE_VIEWS[location.pathname.replace(/\/$/, "")];

  // The app is always light. Dark mode was taken out.
  const theme = "light";
  const resolvedTheme = "light";
  const setTheme = () => {};
  useEffect(() => {
    document.documentElement.dataset.consignmentTheme = "light";
    window.localStorage.removeItem(THEME_STORAGE_KEY);
  }, []);


  return (
    <AppProvider apiKey={apiKey}>

      <s-app-nav>
        {/* Home is hidden in Shopify's sidebar; it stops every /app page from lighting up Approve. */}
        <s-link href="/app" rel="home">Home</s-link>
        <s-link href="/app/approve">Approve</s-link>
        <s-link href="/app/seller-orders">Seller orders</s-link>
        <s-link href="/app/offers">Offers</s-link>
        <s-link href="/app/questions">Questions</s-link>
        <s-link href="/app/appointments">Appointments</s-link>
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
