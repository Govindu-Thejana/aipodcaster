import { ConvexError, v } from "convex/values";

import { internalMutation, internalQuery, query } from "./_generated/server";
import { addToPurchasedBalance } from "./aiCredits";
import { CREDIT_PLANS, getCreditPlan } from "./billingConfig";
import { getCurrency } from "./billingEnv";

// Billing data (Stripe calls live in convex/stripe.ts, which runs in Node.js).

// Subscription statuses that count as "has a subscription" (blocks buying a second one).
const CURRENT_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due", "incomplete", "unpaid"];

// Plans and currency for the pricing page (public).
export const getPlans = query({
  args: {},
  handler: async () => ({ plans: CREDIT_PLANS, currency: getCurrency() }),
});

// The signed-in user's subscription and recent purchases. Null when signed out.
export const getMyBilling = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const userId = identity.subject;

    const subscriptions = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    const subscription =
      subscriptions.find((s) => CURRENT_SUBSCRIPTION_STATUSES.includes(s.status)) ?? null;

    const purchases = await ctx.db
      .query("creditPurchases")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(10);

    const customer = await ctx.db
      .query("stripeCustomers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();

    return {
      hasBillingAccount: customer !== null,
      subscription: subscription && {
        planId: subscription.planId,
        status: subscription.status,
        currentPeriodEnd: subscription.currentPeriodEnd ?? null,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      },
      purchases: purchases.map((p) => ({
        id: p._id,
        createdAt: p._creationTime,
        planId: p.planId,
        credits: p.credits,
        amount: p.amount,
        currency: p.currency,
      })),
    };
  },
});

export const getCustomerId = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const customer = await ctx.db
      .query("stripeCustomers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return customer?.customerId ?? null;
  },
});

// Stores the user's Stripe customer id. If one was saved concurrently, keeps the
// existing one and returns it, so each user has a single customer.
export const saveCustomer = internalMutation({
  args: { userId: v.string(), customerId: v.string() },
  handler: async (ctx, { userId, customerId }) => {
    const existing = await ctx.db
      .query("stripeCustomers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (existing) return existing.customerId;

    await ctx.db.insert("stripeCustomers", { userId, customerId });
    return customerId;
  },
});

export const hasCurrentSubscription = internalQuery({
  args: { userId: v.string() },
  handler: async (ctx, { userId }) => {
    const subscriptions = await ctx.db
      .query("subscriptions")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    return subscriptions.some((s) => CURRENT_SUBSCRIPTION_STATUSES.includes(s.status));
  },
});

// Grants a plan's credits for one paid Stripe object, exactly once.
// `stripeId` is the checkout session (one-time) or invoice (subscription) id.
export const grantPurchase = internalMutation({
  args: {
    userId: v.string(),
    planId: v.string(),
    stripeId: v.string(),
    amount: v.number(),
    currency: v.string(),
  },
  handler: async (ctx, args) => {
    const plan = getCreditPlan(args.planId);
    if (!plan) throw new ConvexError(`Unknown plan "${args.planId}"`);
    if (!args.userId) throw new ConvexError("Missing user id");

    const alreadyGranted = await ctx.db
      .query("creditPurchases")
      .withIndex("by_stripeId", (q) => q.eq("stripeId", args.stripeId))
      .unique();
    if (alreadyGranted) return { granted: false };

    await ctx.db.insert("creditPurchases", {
      userId: args.userId,
      planId: plan.id,
      credits: plan.credits,
      stripeId: args.stripeId,
      amount: args.amount,
      currency: args.currency,
    });
    await addToPurchasedBalance(ctx, args.userId, plan.credits);

    return { granted: true };
  },
});

// Creates or updates the local copy of a Stripe subscription.
export const upsertSubscription = internalMutation({
  args: {
    userId: v.string(),
    subscriptionId: v.string(),
    planId: v.string(),
    status: v.string(),
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("subscriptions")
      .withIndex("by_subscriptionId", (q) => q.eq("subscriptionId", args.subscriptionId))
      .unique();

    if (existing) await ctx.db.patch(existing._id, args);
    else await ctx.db.insert("subscriptions", args);
  },
});
