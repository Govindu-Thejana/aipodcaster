"use node";

import { ConvexError, v } from "convex/values";
import Stripe from "stripe";

import { internal } from "./_generated/api";
import { action, internalAction } from "./_generated/server";
import type { ActionCtx } from "./_generated/server";
import { getCreditPlan } from "./billingConfig";
import { getCurrency } from "./billingEnv";
import { requireIdentity } from "./helpers";

// Stripe integration (Node.js runtime for the official SDK).
// Convex environment variables:
//   STRIPE_SECRET_KEY      sk_test_... / sk_live_...
//   STRIPE_WEBHOOK_SECRET  whsec_... for the https://<deployment>.convex.site/stripe endpoint
//   STRIPE_CURRENCY        optional, default "usd"
//   SITE_URL               the web app's URL for checkout redirects (default http://localhost:3000)
//
// Webhook events to enable: checkout.session.completed,
// checkout.session.async_payment_succeeded, invoice.paid,
// customer.subscription.created, customer.subscription.updated,
// customer.subscription.deleted

const getStripe = () => {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    console.error("STRIPE_SECRET_KEY is not set on the Convex deployment");
    throw new ConvexError("Payments are not available right now.");
  }
  return new Stripe(secretKey);
};

const getSiteUrl = () => (process.env.SITE_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");

// Returns the user's Stripe customer, creating it on first purchase.
const getOrCreateCustomer = async (
  ctx: ActionCtx,
  stripe: Stripe,
  identity: { subject: string; email?: string; name?: string }
): Promise<string> => {
  const userId = identity.subject;
  const existing: string | null = await ctx.runQuery(internal.billing.getCustomerId, { userId });
  if (existing) return existing;

  // The idempotency key prevents duplicate customers if the user double-clicks.
  const customer = await stripe.customers.create(
    { email: identity.email, name: identity.name, metadata: { userId } },
    { idempotencyKey: `create-customer-${userId}` }
  );

  return await ctx.runMutation(internal.billing.saveCustomer, {
    userId,
    customerId: customer.id,
  });
};

// Starts a Stripe Checkout for a credit plan and returns its URL.
export const createCheckoutSession = action({
  args: { planId: v.string() },
  handler: async (ctx, { planId }): Promise<{ url: string }> => {
    const identity = await requireIdentity(ctx);
    const userId = identity.subject;

    const plan = getCreditPlan(planId);
    if (!plan) throw new ConvexError("Please choose a valid plan");

    if (plan.interval) {
      const subscribed: boolean = await ctx.runQuery(internal.billing.hasCurrentSubscription, {
        userId,
      });
      if (subscribed) {
        throw new ConvexError(
          "You already have a subscription. Use “Manage subscription” to change it."
        );
      }
    }

    const stripe = getStripe();
    const customer = await getOrCreateCustomer(ctx, stripe, identity);
    const siteUrl = getSiteUrl();
    // Read back by the webhook to grant the right credits to the right user.
    const metadata = { userId, planId: plan.id };

    const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = {
      quantity: 1,
      price_data: {
        currency: getCurrency(),
        unit_amount: plan.amount,
        product_data: {
          name: `AIPodcastr ${plan.name}`,
          description: `${plan.credits} AI credits${plan.interval ? " every month" : ""}`,
        },
        ...(plan.interval ? { recurring: { interval: plan.interval } } : {}),
      },
    };

    const session = await stripe.checkout.sessions.create({
      mode: plan.interval ? "subscription" : "payment",
      customer,
      client_reference_id: userId,
      line_items: [lineItem],
      metadata,
      ...(plan.interval
        ? { subscription_data: { metadata } }
        : { payment_intent_data: { metadata } }),
      success_url: `${siteUrl}/credits?checkout=success`,
      cancel_url: `${siteUrl}/credits?checkout=cancelled`,
    });

    if (!session.url) {
      console.error("Stripe checkout session has no URL", session.id);
      throw new ConvexError("Could not start checkout. Please try again.");
    }

    return { url: session.url };
  },
});

// Opens the Stripe Customer Portal (manage/cancel subscription, payment methods).
export const createPortalSession = action({
  args: {},
  handler: async (ctx): Promise<{ url: string }> => {
    const identity = await requireIdentity(ctx);

    const customer: string | null = await ctx.runQuery(internal.billing.getCustomerId, {
      userId: identity.subject,
    });
    if (!customer) {
      throw new ConvexError("You don't have any purchases yet.");
    }

    const session = await getStripe().billingPortal.sessions.create({
      customer,
      return_url: `${getSiteUrl()}/credits`,
    });

    return { url: session.url };
  },
});

// Copies a Stripe subscription's state into the `subscriptions` table.
const syncSubscription = async (ctx: ActionCtx, subscription: Stripe.Subscription) => {
  const { userId, planId } = subscription.metadata;
  if (!userId || !planId) {
    console.warn("Subscription without userId/planId metadata", subscription.id);
    return;
  }

  // Since API 2025-03-31 the billing period lives on the subscription items; webhook
  // endpoints pinned to an older API version still send it on the subscription.
  const legacy = subscription as unknown as { current_period_end?: number };
  const periodEnd = subscription.items?.data[0]?.current_period_end ?? legacy.current_period_end;

  await ctx.runMutation(internal.billing.upsertSubscription, {
    userId,
    subscriptionId: subscription.id,
    planId,
    status: subscription.status,
    currentPeriodEnd: periodEnd ? periodEnd * 1000 : undefined,
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  });
};

// Grants credits for a paid one-time checkout session.
const grantForCheckoutSession = async (ctx: ActionCtx, session: Stripe.Checkout.Session) => {
  if (session.mode !== "payment" || session.payment_status !== "paid") return;

  const userId = session.metadata?.userId;
  const planId = session.metadata?.planId;
  if (!userId || !planId) {
    console.error("Paid checkout session without userId/planId metadata", session.id);
    return;
  }

  await ctx.runMutation(internal.billing.grantPurchase, {
    userId,
    planId,
    stripeId: session.id,
    amount: session.amount_total ?? 0,
    currency: session.currency ?? getCurrency(),
  });
};

// Grants credits for a paid subscription invoice (first payment and each renewal).
// Subscription status/period changes arrive separately via customer.subscription.* events.
const grantForInvoice = async (ctx: ActionCtx, stripe: Stripe, invoice: Stripe.Invoice) => {
  // Since API 2025-03-31 subscription details are under invoice.parent; webhook
  // endpoints pinned to an older API version send them at the top level instead.
  const legacy = invoice as unknown as {
    subscription?: string | { id: string } | null;
    subscription_details?: { metadata?: Record<string, string> | null } | null;
  };
  const details = invoice.parent?.subscription_details;
  const subscriptionRef = details?.subscription ?? legacy.subscription;
  if (!subscriptionRef || !invoice.id) return; // not a subscription invoice

  // The invoice carries a snapshot of the subscription metadata set at checkout.
  const metadata = details?.metadata ?? legacy.subscription_details?.metadata ?? {};
  let userId = metadata.userId;
  let planId = metadata.planId;

  // Fallback: read the subscription itself (with the SDK's current API version).
  if (!userId || !planId) {
    const subscriptionId =
      typeof subscriptionRef === "string" ? subscriptionRef : subscriptionRef.id;
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    userId = userId || subscription.metadata.userId;
    planId = planId || subscription.metadata.planId;
  }

  if (!userId || !planId) {
    console.error("Paid invoice without userId/planId metadata", invoice.id);
    return;
  }

  await ctx.runMutation(internal.billing.grantPurchase, {
    userId,
    planId,
    stripeId: invoice.id,
    amount: invoice.amount_paid,
    currency: invoice.currency,
  });
};

// Verifies and processes a Stripe webhook. Returns the HTTP status to send back.
// Throws on processing errors so the endpoint returns 500 and Stripe retries.
export const handleWebhook = internalAction({
  args: { payload: v.string(), signature: v.string() },
  handler: async (ctx, { payload, signature }): Promise<{ status: number }> => {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error("STRIPE_WEBHOOK_SECRET is not set on the Convex deployment");
      return { status: 500 };
    }

    const stripe = getStripe();
    let event: Stripe.Event;
    try {
      event = await stripe.webhooks.constructEventAsync(payload, signature, webhookSecret);
    } catch (error) {
      console.error("Stripe webhook signature verification failed", error);
      return { status: 400 };
    }

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await grantForCheckoutSession(ctx, event.data.object);
        break;
      case "invoice.paid":
        await grantForInvoice(ctx, stripe, event.data.object);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await syncSubscription(ctx, event.data.object);
        break;
      default:
        // Other events are acknowledged and ignored.
        break;
    }

    return { status: 200 };
  },
});
