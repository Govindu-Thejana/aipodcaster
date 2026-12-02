import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, query } from "./_generated/server";
import type { ActionCtx, MutationCtx } from "./_generated/server";
import { AI_CREDIT_COSTS, DEFAULT_DAILY_CREDITS_PER_USER } from "./aiConfig";
import type { AiFeature } from "./aiConfig";

// AI credits
// - Each user gets free daily credits (reset at midnight UTC), spent first.
// - Purchased credits never expire and are spent after the daily credits.
// - Each provider also has an app-wide daily request cap that protects the provider
//   quota (e.g. the Gemini free tier); when reached, that feature pauses for the day.
// All limits are configurable with Convex environment variables (defaults below).

const DEFAULT_GLOBAL_DAILY_LIMITS: Record<AiFeature, number> = {
  script: 400, // Gemini Flash-Lite free tier is ~500 requests/day
  audio: 50, // RapidAPI text-to-speech plan (adjust to your plan)
  thumbnail: 50, // RapidAPI image plan (adjust to your plan)
};

const GLOBAL_LIMIT_ENV_VARS: Record<AiFeature, string> = {
  script: "AI_GLOBAL_DAILY_LIMIT_SCRIPT",
  audio: "AI_GLOBAL_DAILY_LIMIT_AUDIO",
  thumbnail: "AI_GLOBAL_DAILY_LIMIT_THUMBNAIL",
};

const FEATURE_LABELS: Record<AiFeature, string> = {
  script: "script writing",
  audio: "audio generation",
  thumbnail: "thumbnail generation",
};

const aiFeature = v.union(v.literal("script"), v.literal("audio"), v.literal("thumbnail"));

// Reads a non-negative integer env var; falls back to the default if unset/invalid.
const readLimit = (name: string, fallback: number) => {
  const raw = process.env[name]?.trim();
  const value = raw ? Number(raw) : NaN;
  return Number.isInteger(value) && value >= 0 ? value : fallback;
};

const dailyCreditsPerUser = () =>
  readLimit("AI_DAILY_CREDITS_PER_USER", DEFAULT_DAILY_CREDITS_PER_USER);

const globalDailyLimit = (feature: AiFeature) =>
  readLimit(GLOBAL_LIMIT_ENV_VARS[feature], DEFAULT_GLOBAL_DAILY_LIMITS[feature]);

// Comma-separated Clerk user ids that are not limited by daily credits
// (they are still counted against the global provider caps).
const isUnlimitedUser = (userId: string) =>
  (process.env.AI_UNLIMITED_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .includes(userId);

// UTC calendar day, e.g. "2026-12-02".
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

const nextUtcMidnight = (now: number) => {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
};

const getDailyUsage = (ctx: MutationCtx, userId: string, day: string) =>
  ctx.db
    .query("aiDailyUsage")
    .withIndex("by_user_day", (q) => q.eq("userId", userId).eq("day", day))
    .unique();

const getBalance = (ctx: MutationCtx, userId: string) =>
  ctx.db
    .query("aiCreditBalances")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();

const getGlobalUsage = (ctx: MutationCtx, day: string, feature: AiFeature) =>
  ctx.db
    .query("aiGlobalUsage")
    .withIndex("by_day_feature", (q) => q.eq("day", day).eq("feature", feature))
    .unique();

const setDailyUsage = async (
  ctx: MutationCtx,
  existing: Doc<"aiDailyUsage"> | null,
  userId: string,
  day: string,
  credits: number
) => {
  if (existing) await ctx.db.patch(existing._id, { credits });
  else await ctx.db.insert("aiDailyUsage", { userId, day, credits });
};

const setGlobalUsage = async (
  ctx: MutationCtx,
  existing: Doc<"aiGlobalUsage"> | null,
  day: string,
  feature: AiFeature,
  requests: number
) => {
  if (existing) await ctx.db.patch(existing._id, { requests });
  else await ctx.db.insert("aiGlobalUsage", { day, feature, requests });
};

export interface CreditReservation {
  day: string;
  fromDaily: number;
  fromPurchased: number;
}

// Reserves the credits for one generation, atomically (Convex mutations are
// transactional, so concurrent requests cannot both spend the last credit).
export const reserveCredits = internalMutation({
  args: { userId: v.string(), feature: aiFeature },
  handler: async (ctx, { userId, feature }): Promise<CreditReservation> => {
    const day = utcDay(Date.now());
    const cost = AI_CREDIT_COSTS[feature];

    const globalUsage = await getGlobalUsage(ctx, day, feature);
    if ((globalUsage?.requests ?? 0) >= globalDailyLimit(feature)) {
      throw new ConvexError(
        `AI ${FEATURE_LABELS[feature]} has reached today's limit. Please try again tomorrow.`
      );
    }

    const dailyUsage = await getDailyUsage(ctx, userId, day);
    const dailyUsed = dailyUsage?.credits ?? 0;
    let fromDaily = cost;
    let fromPurchased = 0;

    if (!isUnlimitedUser(userId)) {
      const dailyRemaining = Math.max(0, dailyCreditsPerUser() - dailyUsed);
      const balance = await getBalance(ctx, userId);
      const purchased = balance?.purchasedCredits ?? 0;

      if (dailyRemaining + purchased < cost) {
        throw new ConvexError(
          `Not enough AI credits: this needs ${cost} and you have ${dailyRemaining + purchased} left. ` +
            "Free credits reset at midnight UTC."
        );
      }

      fromDaily = Math.min(cost, dailyRemaining);
      fromPurchased = cost - fromDaily;

      if (fromPurchased > 0) {
        await ctx.db.patch(balance!._id, { purchasedCredits: purchased - fromPurchased });
      }
    }

    // Unlimited users' usage is still recorded (for visibility), not enforced.
    if (fromDaily > 0) {
      await setDailyUsage(ctx, dailyUsage, userId, day, dailyUsed + fromDaily);
    }
    await setGlobalUsage(ctx, globalUsage, day, feature, (globalUsage?.requests ?? 0) + 1);

    return { day, fromDaily, fromPurchased };
  },
});

// Returns reserved credits to where they came from (used when a generation fails).
export const refundCredits = internalMutation({
  args: {
    userId: v.string(),
    feature: aiFeature,
    day: v.string(),
    fromDaily: v.number(),
    fromPurchased: v.number(),
  },
  handler: async (ctx, { userId, feature, day, fromDaily, fromPurchased }) => {
    if (fromDaily > 0) {
      const dailyUsage = await getDailyUsage(ctx, userId, day);
      if (dailyUsage) {
        await ctx.db.patch(dailyUsage._id, {
          credits: Math.max(0, dailyUsage.credits - fromDaily),
        });
      }
    }

    if (fromPurchased > 0) {
      const balance = await getBalance(ctx, userId);
      if (balance) {
        await ctx.db.patch(balance._id, {
          purchasedCredits: balance.purchasedCredits + fromPurchased,
        });
      } else {
        await ctx.db.insert("aiCreditBalances", { userId, purchasedCredits: fromPurchased });
      }
    }

    const globalUsage = await getGlobalUsage(ctx, day, feature);
    if (globalUsage) {
      await ctx.db.patch(globalUsage._id, { requests: Math.max(0, globalUsage.requests - 1) });
    }
  },
});

// Adds purchased credits to a user's balance. Used inside other mutations
// (e.g. billing.grantPurchase) so the grant is part of the same transaction.
export const addToPurchasedBalance = async (ctx: MutationCtx, userId: string, credits: number) => {
  if (!Number.isInteger(credits) || credits <= 0) {
    throw new ConvexError("Credits must be a positive whole number");
  }

  const balance = await getBalance(ctx, userId);
  if (balance) {
    await ctx.db.patch(balance._id, { purchasedCredits: balance.purchasedCredits + credits });
  } else {
    await ctx.db.insert("aiCreditBalances", { userId, purchasedCredits: credits });
  }
};

// Adds purchased credits to a user's balance (internal; e.g. manual support grants).
export const addPurchasedCredits = internalMutation({
  args: { userId: v.string(), credits: v.number() },
  handler: async (ctx, { userId, credits }) => {
    await addToPurchasedBalance(ctx, userId, credits);
  },
});

// Runs `generate` after reserving credits for `feature`; refunds them if it throws.
// Validate user input BEFORE calling this, so invalid requests cost nothing.
export const withAiCredits = async <T>(
  ctx: ActionCtx,
  userId: string,
  feature: AiFeature,
  generate: () => Promise<T>
): Promise<T> => {
  const reservation: CreditReservation = await ctx.runMutation(
    internal.aiCredits.reserveCredits,
    { userId, feature }
  );

  try {
    return await generate();
  } catch (error) {
    try {
      await ctx.runMutation(internal.aiCredits.refundCredits, {
        userId,
        feature,
        ...reservation,
      });
    } catch (refundError) {
      console.error("Failed to refund AI credits", { userId, feature, reservation }, refundError);
    }
    throw error;
  }
};

// The signed-in user's credit status, for the UI. Returns null when signed out.
export const getMyCredits = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const now = Date.now();
    const userId = identity.subject;
    const day = utcDay(now);

    const dailyUsage = await ctx.db
      .query("aiDailyUsage")
      .withIndex("by_user_day", (q) => q.eq("userId", userId).eq("day", day))
      .unique();
    const balance = await ctx.db
      .query("aiCreditBalances")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();

    const dailyLimit = dailyCreditsPerUser();
    const dailyRemaining = Math.max(0, dailyLimit - (dailyUsage?.credits ?? 0));
    const purchased = balance?.purchasedCredits ?? 0;

    return {
      unlimited: isUnlimitedUser(userId),
      dailyLimit,
      dailyRemaining,
      purchased,
      totalRemaining: dailyRemaining + purchased,
      resetsAt: nextUtcMidnight(now),
    };
  },
});
