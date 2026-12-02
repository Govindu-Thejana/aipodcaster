import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requireIdentity } from "./helpers";

export const findUserByClerkId = (
    ctx: QueryCtx | MutationCtx,
    clerkId: string
): Promise<Doc<"users"> | null> =>
    ctx.db
        .query("users")
        .withIndex("by_clerkId", (q) => q.eq("clerkId", clerkId))
        .first();

// Creates the user, or updates the given fields if the user already exists.
// Used by the Clerk webhook and by `syncCurrentUser`, which may run in any order.
const upsertUser = async (
    ctx: MutationCtx,
    clerkId: string,
    fields: { email?: string; imageUrl?: string; name?: string }
) => {
    const user = await findUserByClerkId(ctx, clerkId);

    if (!user) {
        await ctx.db.insert("users", {
            clerkId,
            email: fields.email ?? "",
            imageUrl: fields.imageUrl ?? "",
            name: fields.name || "Podcaster",
        });
        return;
    }

    // Only overwrite with real values, never with blanks.
    const changes: Partial<Doc<"users">> = {};
    if (fields.email && fields.email !== user.email) changes.email = fields.email;
    if (fields.name && fields.name !== user.name) changes.name = fields.name;
    if (fields.imageUrl && fields.imageUrl !== user.imageUrl) changes.imageUrl = fields.imageUrl;
    if (Object.keys(changes).length === 0) return;

    await ctx.db.patch(user._id, changes);

    // Keep the author picture on the user's podcasts in sync.
    if (changes.imageUrl) {
        const podcasts = await ctx.db
            .query("podcasts")
            .filter((q) => q.eq(q.field("authorId"), clerkId))
            .collect();
        await Promise.all(
            podcasts.map((p) => ctx.db.patch(p._id, { authorImageUrl: changes.imageUrl }))
        );
    }
};

// Public profile of a user, or null if there is no such user.
export const getUserById = query({
    args: { clerkId: v.string() },
    handler: async (ctx, args) => {
        const user = await findUserByClerkId(ctx, args.clerkId);
        if (!user) return null;

        // Public query: return only public profile fields (never email).
        return {
            _id: user._id,
            _creationTime: user._creationTime,
            clerkId: user.clerkId,
            name: user.name,
            imageUrl: user.imageUrl,
        };
    },
});

// this query is used to get the top user by podcast count. first the podcast is sorted by views and then the user is sorted by total podcasts, so the user with the most podcasts will be at the top.
export const getTopUserByPodcastCount = query({
    args: {},
    handler: async (ctx, args) => {
        const user = await ctx.db.query("users").collect();

        const userData = await Promise.all(
            user.map(async (u) => {
                const podcasts = await ctx.db
                    .query("podcasts")
                    .filter((q) => q.eq(q.field("authorId"), u.clerkId))
                    .collect();

                const sortedPodcasts = podcasts.sort((a, b) => b.views - a.views);

                // Public query: return only public profile fields (never email).
                return {
                    _id: u._id,
                    _creationTime: u._creationTime,
                    clerkId: u.clerkId,
                    name: u.name,
                    imageUrl: u.imageUrl,
                    totalPodcasts: podcasts.length,
                    podcast: sortedPodcasts.map((p) => ({
                        podcastTitle: p.podcastTitle,
                        podcastId: p._id,
                    })),
                };
            })
        );

        return userData.sort((a, b) => b.totalPodcasts - a.totalPodcasts);
    },
});

// Saves the signed-in user from their Clerk session token. Called by the client on
// sign-in, so users exist even if the Clerk webhook is missing or delayed.
export const syncCurrentUser = mutation({
    args: {},
    handler: async (ctx) => {
        const identity = await requireIdentity(ctx);
        const email = identity.email?.trim() || undefined;

        await upsertUser(ctx, identity.subject, {
            email,
            imageUrl: identity.pictureUrl || undefined,
            name:
                identity.givenName ||
                identity.name ||
                identity.nickname ||
                email?.split("@")[0] ||
                undefined,
        });
    },
});

export const createUser = internalMutation({
    args: {
        clerkId: v.string(),
        email: v.string(),
        imageUrl: v.string(),
        name: v.string(),
    },
    handler: async (ctx, { clerkId, ...fields }) => {
        await upsertUser(ctx, clerkId, fields);
    },
});

export const updateUser = internalMutation({
    args: {
        clerkId: v.string(),
        imageUrl: v.string(),
        email: v.string(),
        name: v.optional(v.string()),
    },
    handler: async (ctx, { clerkId, ...fields }) => {
        await upsertUser(ctx, clerkId, fields);
    },
});

export const deleteUser = internalMutation({
    args: { clerkId: v.string() },
    handler: async (ctx, args) => {
        const user = await findUserByClerkId(ctx, args.clerkId);
        // Already gone: nothing to do (so Clerk doesn't retry the webhook forever).
        if (user) await ctx.db.delete(user._id);
    },
});
