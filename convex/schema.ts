import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
    podcasts: defineTable({
        user: v.id('users'),
        podcastTitle: v.string(),
        podcastDescription: v.string(),
        audioUrl: v.string(),
        audioStorageId: v.id('_storage'),
        imageUrl: v.string(),
        imageStorageId: v.id('_storage'),
        author: v.string(),
        authorId: v.string(),
        authorImageUrl: v.string(),
        voicePrompt: v.string(), 
        imagePrompt: v.string(),
        voiceType: v.string(),
        audioDuration: v.number(),
        views: v.number(),
        tags: v.optional(v.array(v.string())),
    })
        .index('by_audioStorageId', ['audioStorageId'])
        .index('by_imageStorageId', ['imageStorageId'])
        .searchIndex('search_author', { searchField: 'author' })
        .searchIndex('search_title', { searchField: 'podcastTitle' })
        .searchIndex('search_body', { searchField: 'podcastDescription' }),
    // Files generated/uploaded while creating or editing a podcast that are not yet
    // attached to one. Attached on submit; abandoned ones are deleted by a cron.
    pendingFiles: defineTable({
        storageId: v.id('_storage'),
        ownerId: v.string(), // Clerk user id
        kind: v.union(v.literal('audio'), v.literal('image')),
    })
        .index('by_storageId', ['storageId']),
    // AI credits (see convex/aiCredits.ts). Free daily credits are spent first,
    // then purchased credits (which never expire).
    aiDailyUsage: defineTable({
        userId: v.string(), // Clerk user id
        day: v.string(), // UTC date, YYYY-MM-DD
        credits: v.number(), // free daily credits used
    })
        .index('by_user_day', ['userId', 'day']),
    aiCreditBalances: defineTable({
        userId: v.string(), // Clerk user id
        purchasedCredits: v.number(),
    })
        .index('by_user', ['userId']),
    // App-wide requests per provider per day, to stay within provider quotas.
    aiGlobalUsage: defineTable({
        day: v.string(), // UTC date, YYYY-MM-DD
        feature: v.union(v.literal('script'), v.literal('audio'), v.literal('thumbnail')),
        requests: v.number(),
    })
        .index('by_day_feature', ['day', 'feature']),
    // Stripe billing (see convex/billing.ts and convex/stripe.ts).
    stripeCustomers: defineTable({
        userId: v.string(), // Clerk user id
        customerId: v.string(), // Stripe customer id (cus_...)
    })
        .index('by_user', ['userId'])
        .index('by_customer', ['customerId']),
    // One row per paid Stripe object (checkout session or invoice). The unique
    // stripeId makes credit grants idempotent when Stripe retries webhooks.
    creditPurchases: defineTable({
        userId: v.string(),
        planId: v.string(),
        credits: v.number(),
        stripeId: v.string(), // cs_... (one-time) or in_... (subscription invoice)
        amount: v.number(), // minor units
        currency: v.string(),
    })
        .index('by_stripeId', ['stripeId'])
        .index('by_user', ['userId']),
    subscriptions: defineTable({
        userId: v.string(),
        subscriptionId: v.string(), // Stripe subscription id (sub_...)
        planId: v.string(),
        status: v.string(), // Stripe status: active, past_due, canceled, ...
        currentPeriodEnd: v.optional(v.number()), // ms since epoch
        cancelAtPeriodEnd: v.boolean(),
    })
        .index('by_user', ['userId'])
        .index('by_subscriptionId', ['subscriptionId']),
    // One row per (podcast, listener) so each signed-in user counts as one view.
    podcastViews: defineTable({
        podcastId: v.id('podcasts'),
        viewerId: v.string(), // Clerk user id
    })
        .index('by_podcast_viewer', ['podcastId', 'viewerId']),
    users: defineTable({
        email: v.string(),
        imageUrl: v.string(),
        clerkId: v.string(),
        name: v.string(),
    })
        .index('by_clerkId', ['clerkId']),
    tasks: defineTable({
        _id: v.string(),
        isCompleted: v.boolean(),
        text: v.string(),
    })
});
