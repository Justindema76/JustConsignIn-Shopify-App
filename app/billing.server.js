// app/billing.server.js
//
// JustConsignIn Shopify Billing
//
// TIER1 = Manual
// TIER2 = Manual + Shopify Sync
//
// Shopify Billing API only.
// No Stripe, PayPal, or external billing.

// Plans merchants pick on Shopify's hosted pricing page (set up in the
// Partner Dashboard): Free, Shopify and Marketplace. TIER1 is the old $19
// plan, kept so stores already on it keep working.
export const FREE_ITEM_LIMIT = 50;

export const PLANS = {
  FREE: {
    key: 'FREE',
    name: 'Free',
    displayName: 'Free',
    amount: 0,
    currencyCode: 'USD',
    interval: 'EVERY_30_DAYS',
    trialDays: 0,
    description: 'In-store consignment for stores getting started.',
    features: [
      'Consignors and items',
      `Up to ${FREE_ITEM_LIMIT} items for sale at a time`,
      'Manual sales and payouts',
      'Reports',
    ],
  },

  TIER1: {
    key: 'TIER1',
    name: 'JustConsignIn - Manual',
    displayName: 'Manual',
    amount: 19,
    currencyCode: 'USD',
    interval: 'EVERY_30_DAYS',
    trialDays: 30,

    description:
      'Manual consignment management for stores that do not need Shopify product syncing.',

    features: [
      'Consignors',
      'Items',
      'Manual sales',
      'Payouts',
      'Transactions',
      'Reports',
      'CSV import / export',
    ],
  },

  TIER2: {
    key: 'TIER2',
    name: 'JustConsignIn - Manual + Shopify Sync',
    displayName: 'Growth',
    amount: 29,
    currencyCode: 'USD',
    interval: 'EVERY_30_DAYS',
    trialDays: 30,

    description:
      'Full consignment management with Shopify products, POS, inventory and Online Store publishing.',

    features: [
      'Everything in Free, with no item limit',
      'Create real Shopify products',
      'Upload product photos',
      'Shopify POS sync',
      'Online Store publishing',
      'Inventory synchronization',
      'Automatic Shopify sale tracking',
    ],
  },

  MARKETPLACE: {
    key: 'MARKETPLACE',
    name: 'Marketplace',
    displayName: 'Marketplace',
    amount: 49,
    currencyCode: 'USD',
    interval: 'EVERY_30_DAYS',
    trialDays: 30,
    description:
      'Everything in Growth, plus online sellers who post their own items on your store.',
    features: [
      'Everything in Growth',
      'Sell with us: online sellers post their own items',
      'A shop page for every seller',
      'Make an offer',
      'Watch list',
      'Seller orders and shipping tracking',
    ],
  },
};

// What each plan can do.
export function planAllows(planKey, feature) {
  if (feature === 'shopify') return planKey === 'TIER2' || planKey === 'MARKETPLACE';
  if (feature === 'marketplace') return planKey === 'MARKETPLACE';
  return Boolean(planKey);
}

// How many items can be for sale at once, or null for no limit.
export function itemLimit(planKey) {
  return planKey === 'FREE' ? FREE_ITEM_LIMIT : null;
}


/* =========================================================
   GRAPHQL
   ========================================================= */

const ACTIVE_SUBSCRIPTIONS_QUERY = `#graphql
  query ActiveSubscriptions {
    currentAppInstallation {
      activeSubscriptions {
        id
        name
        status
        createdAt
        currentPeriodEnd
        trialDays
      }
    }
  }
`;


const CREATE_SUBSCRIPTION_MUTATION = `#graphql
  mutation AppSubscriptionCreate(
    $name: String!
    $lineItems: [AppSubscriptionLineItemInput!]!
    $returnUrl: URL!
    $test: Boolean
    $trialDays: Int
    $replacementBehavior: AppSubscriptionReplacementBehavior
  ) {
    appSubscriptionCreate(
      name: $name
      returnUrl: $returnUrl
      lineItems: $lineItems
      test: $test
      trialDays: $trialDays
      replacementBehavior: $replacementBehavior
    ) {
      confirmationUrl

      appSubscription {
        id
        name
        status
      }

      userErrors {
        field
        message
      }
    }
  }
`;


const CANCEL_SUBSCRIPTION_MUTATION = `#graphql
  mutation AppSubscriptionCancel(
    $id: ID!
    $prorate: Boolean
  ) {
    appSubscriptionCancel(
      id: $id
      prorate: $prorate
    ) {
      appSubscription {
        id
        name
        status
      }

      userErrors {
        field
        message
      }
    }
  }
`;


/* =========================================================
   HELPERS
   ========================================================= */

/*
 * Subscription name -> plan key.
 *
 * Legacy Billing API names (PLANS.*.name) are kept so any existing
 * subscriptions still resolve. Shopify App Pricing subscriptions report the
 * plan display name set in the Partner Dashboard:
 *   'Starter'     -> TIER1 ($19)
 *   'Growth'      -> TIER2 ($29)
 *   'Beta Tester' -> TIER2 (private, $0, full access)
 * If a plan is renamed in the Partner Dashboard, update this map.
 */
// Shopify sends a plan's display name, which is 'Test plan'. Its name on
// invoices is 'Shopify Test', so that works too.
const TEST_PLANS = ['Test plan', 'Shopify Test'];
const SUBSCRIPTION_NAME_TO_PLAN = {
  // Stores from before the hosted pricing page keep everything.
  [PLANS.TIER1.name]: 'TIER1',
  [PLANS.TIER2.name]: 'MARKETPLACE',
  Starter: 'TIER1',
  Growth: 'TIER2',
  'Beta Tester': 'MARKETPLACE',
  Free: 'FREE',
  Marketplace: 'MARKETPLACE',
  'Founding store': 'MARKETPLACE',
  // Shopify's own $0 plan for trying out charges. Only stores added to it see it.
  ...Object.fromEntries(TEST_PLANS.map((name) => [name, 'MARKETPLACE'])),
};

function planKeyFromSubscriptionName(name) {
  return SUBSCRIPTION_NAME_TO_PLAN[name] || null;
}


export async function onTestPlan(admin) {
  return TEST_PLANS.includes((await getActiveSubscription(admin))?.name);
}


function graphqlErrors(data) {
  if (!data?.errors?.length) {
    return null;
  }

  return data.errors
    .map((error) => error.message)
    .join(', ');
}


function userErrors(errors = []) {
  if (!errors.length) {
    return null;
  }

  return errors
    .map((error) => error.message)
    .join(', ');
}


/* =========================================================
   ACTIVE SUBSCRIPTION
   ========================================================= */

export async function getActiveSubscription(admin) {
  const response = await admin.graphql(
    ACTIVE_SUBSCRIPTIONS_QUERY,
  );

  const data = await response.json();

  const topLevelError = graphqlErrors(data);

  if (topLevelError) {
    throw new Error(topLevelError);
  }

  const subscriptions =
    data?.data
      ?.currentAppInstallation
      ?.activeSubscriptions || [];

  const active =
    subscriptions.find(
      (subscription) =>
        subscription.status === 'ACTIVE',
    ) || null;

  if (!active) {
    return null;
  }

  return {
    ...active,

    planKey:
      planKeyFromSubscriptionName(
        active.name,
      ),
  };
}


/* =========================================================
   ACTIVE PLAN
   ========================================================= */

export async function getActivePlan(admin) {
  const subscription =
    await getActiveSubscription(admin);

  return subscription?.planKey || null;
}


/* =========================================================
   CREATE / CHANGE PLAN
   ========================================================= */

export async function createSubscription(
  admin,
  planKey,
  {
    returnUrl,
    isTest = false,
  },
) {
  const plan = PLANS[planKey];

  if (!plan) {
    throw new Error(
      `Unknown plan: ${planKey}`,
    );
  }

  if (!returnUrl) {
    throw new Error(
      'A Shopify billing returnUrl is required.',
    );
  }

  const response = await admin.graphql(
    CREATE_SUBSCRIPTION_MUTATION,
    {
      variables: {
        name: plan.name,

        returnUrl,

        test: isTest,

        trialDays:
          plan.trialDays || 0,

        replacementBehavior:
          'STANDARD',

        lineItems: [
          {
            plan: {
              appRecurringPricingDetails: {
                price: {
                  amount:
                    plan.amount,

                  currencyCode:
                    plan.currencyCode,
                },

                interval:
                  plan.interval,
              },
            },
          },
        ],
      },
    },
  );

  const data = await response.json();

  const topLevelError =
    graphqlErrors(data);

  if (topLevelError) {
    throw new Error(
      topLevelError,
    );
  }

  const result =
    data?.data
      ?.appSubscriptionCreate;

  if (!result) {
    throw new Error(
      'Shopify did not return appSubscriptionCreate data.',
    );
  }

  const mutationError =
    userErrors(
      result.userErrors,
    );

  if (mutationError) {
    throw new Error(
      mutationError,
    );
  }

  if (!result.confirmationUrl) {
    throw new Error(
      'Shopify did not return a billing confirmation URL.',
    );
  }

  return result.confirmationUrl;
}


/* =========================================================
   CANCEL SUBSCRIPTION
   ========================================================= */

export async function cancelActiveSubscription(
  admin,
  {
    prorate = false,
  } = {},
) {
  const subscription =
    await getActiveSubscription(
      admin,
    );

  if (!subscription?.id) {
    throw new Error(
      'No active Shopify subscription was found.',
    );
  }

  const response = await admin.graphql(
    CANCEL_SUBSCRIPTION_MUTATION,
    {
      variables: {
        id: subscription.id,
        prorate,
      },
    },
  );

  const data = await response.json();

  const topLevelError =
    graphqlErrors(data);

  if (topLevelError) {
    throw new Error(
      topLevelError,
    );
  }

  const result =
    data?.data
      ?.appSubscriptionCancel;

  if (!result) {
    throw new Error(
      'Shopify did not return appSubscriptionCancel data.',
    );
  }

  const mutationError =
    userErrors(
      result.userErrors,
    );

  if (mutationError) {
    throw new Error(
      mutationError,
    );
  }

  return (
    result.appSubscription ||
    null
  );
}


/* =========================================================
   TIER 2 GUARD
   ========================================================= */

export async function requireTier2(admin) {
  const plan =
    await getActivePlan(admin);

  if (!planAllows(plan, 'shopify')) {
    throw new Response(
      JSON.stringify({
        error:
          'This needs the Growth or Marketplace plan. Change your plan under Pricing.',
      }),
      {
        status: 402,

        headers: {
          'Content-Type':
            'application/json',
        },
      },
    );
  }

  return plan;
}


/* =========================================================
   ACTIVE PLAN GUARD
   ========================================================= */

export async function requireActivePlan(admin) {
  const plan =
    await getActivePlan(admin);

  if (!plan) {
    throw new Response(
      JSON.stringify({
        error:
          'No active subscription. Choose a plan to continue.',
      }),
      {
        status: 402,

        headers: {
          'Content-Type':
            'application/json',
        },
      },
    );
  }

  return plan;
}

/* =========================================================
   MARKETPLACE (Sell with us, offers, watch list)
   ========================================================= */

// Storefront requests ask this often, so the answer is kept for a few
// minutes per store.
const planCache = new Map();
export async function activePlanCached(admin, shop) {
  const key = shop || 'shop';
  const hit = planCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.plan;
  const plan = await getActivePlan(admin);
  planCache.set(key, { plan, at: Date.now() });
  return plan;
}

export async function hasMarketplace(admin, shop) {
  try {
    return planAllows(await activePlanCached(admin, shop), 'marketplace');
  } catch (error) {
    console.warn('Could not check the plan', error?.message);
    return false;
  }
}
