import { ConvexError, v } from "convex/values";

import { internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { normalizeTags } from "./aiConfig";
import { attachPendingFile } from "./files";
import { requireIdentity } from "./helpers";

// Loads a podcast and checks that the signed-in user is its author.
async function getOwnedPodcast(ctx: MutationCtx, podcastId: Id<"podcasts">) {
  const identity = await requireIdentity(ctx);
  const podcast = await ctx.db.get(podcastId);

  if (!podcast) {
    throw new ConvexError("Podcast not found");
  }

  if (podcast.authorId !== identity.subject) {
    throw new ConvexError("You can only modify your own podcasts");
  }

  return podcast;
}

// Deletes a stored file if it still exists (deleting a missing file throws).
async function deleteStoredFile(ctx: MutationCtx, storageId: Id<"_storage">) {
  if (await ctx.db.system.get(storageId)) {
    await ctx.storage.delete(storageId);
  }
}

// create podcast mutation
export const createPodcast = mutation({
  args: {
    audioStorageId: v.id("_storage"),
    imageStorageId: v.id("_storage"),
    podcastTitle: v.string(),
    podcastDescription: v.string(),
    voicePrompt: v.string(),
    imagePrompt: v.string(),
    voiceType: v.string(),
    audioDuration: v.number(),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);

    // Match on the Clerk user id (JWT subject) rather than email: it is stable,
    // always present, and is what imported users are keyed on.
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("clerkId"), identity.subject))
      .first();

    if (!user) {
      throw new ConvexError("User not found");
    }

    const podcastTitle = args.podcastTitle.trim();
    const podcastDescription = args.podcastDescription.trim();

    if (!podcastTitle || !podcastDescription) {
      throw new ConvexError("Title and description are required");
    }

    // Only files this user generated/uploaded (and not yet used) can be attached.
    await attachPendingFile(ctx, args.audioStorageId, identity.subject, "audio");
    await attachPendingFile(ctx, args.imageStorageId, identity.subject, "image");

    // Derive file URLs on the server instead of trusting URLs sent by the client.
    const audioUrl = await ctx.storage.getUrl(args.audioStorageId);
    const imageUrl = await ctx.storage.getUrl(args.imageStorageId);

    if (!audioUrl || !imageUrl) {
      throw new ConvexError("Audio or thumbnail file not found");
    }

    return await ctx.db.insert("podcasts", {
      user: user._id,
      podcastTitle,
      podcastDescription,
      audioUrl,
      audioStorageId: args.audioStorageId,
      imageUrl,
      imageStorageId: args.imageStorageId,
      author: user.name,
      authorId: user.clerkId,
      authorImageUrl: user.imageUrl,
      voicePrompt: args.voicePrompt,
      imagePrompt: args.imagePrompt,
      voiceType: args.voiceType,
      audioDuration: args.audioDuration,
      views: 0,
      tags: normalizeTags(args.tags ?? []),
    });
  },
});

// Used by the public /download HTTP endpoint (convex/http.ts).
// Accepts an untrusted string id and returns null if it is not a valid podcast.
export const getPodcastForDownload = internalQuery({
  args: {
    podcastId: v.string(),
  },
  handler: async (ctx, args) => {
    const podcastId = ctx.db.normalizeId("podcasts", args.podcastId);
    if (!podcastId) return null;

    const podcast = await ctx.db.get(podcastId);
    if (!podcast) return null;

    return {
      podcastTitle: podcast.podcastTitle,
      podcastDescription: podcast.podcastDescription,
      author: podcast.author,
      audioStorageId: podcast.audioStorageId,
      imageStorageId: podcast.imageStorageId,
    };
  },
});

// this query will get all the podcasts based on the voiceType of the podcast , which we are showing in the Similar Podcasts section.
export const getPodcastByVoiceType = query({
  args: {
    podcastId: v.id("podcasts"),
  },
  handler: async (ctx, args) => {
    const podcast = await ctx.db.get(args.podcastId);

    return await ctx.db
      .query("podcasts")
      .filter((q) =>
        q.and(
          q.eq(q.field("voiceType"), podcast?.voiceType),
          q.neq(q.field("_id"), args.podcastId)
        )
      )
      .collect();
  },
});

// this query will get all the podcasts.
export const getAllPodcasts = query({
  handler: async (ctx) => {
    return await ctx.db.query("podcasts").order("desc").collect();
  },
});

// this query will get the podcast by the podcastId.
export const getPodcastById = query({
  args: {
    podcastId: v.id("podcasts"),
  },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.podcastId);
  },
});

// this query will get the podcasts based on the views of the podcast , which we are showing in the Trending Podcasts section.
export const getTrendingPodcasts = query({
  handler: async (ctx) => {
    const podcast = await ctx.db.query("podcasts").collect();

    return podcast.sort((a, b) => b.views - a.views).slice(0, 4);
  },
});

// this query will get the latest podcast based on _creationTime
export const getLatestPodcasts = query({
  handler: async (ctx) => {
    // Fetch all podcasts
    const podcasts = await ctx.db.query("podcasts").collect();

    // Sort podcasts by _creationTime in descending order
    const sortedPodcasts = podcasts.sort((a, b) => b._creationTime - a._creationTime);

    // Return the latest podcast (first in the sorted list)
    return sortedPodcasts.slice(0, 4);
  },
});


// this query will get the podcast by the authorId.
export const getPodcastByAuthorId = query({
  args: {
    authorId: v.string(),
  },
  handler: async (ctx, args) => {
    const podcasts = await ctx.db
      .query("podcasts")
      .filter((q) => q.eq(q.field("authorId"), args.authorId))
      .collect();

    const totalListeners = podcasts.reduce(
      (sum, podcast) => sum + podcast.views,
      0
    );

    return { podcasts, listeners: totalListeners };
  },
});

// this query will get the podcast by the search query.
export const getPodcastBySearch = query({
  args: {
    search: v.string(),
  },
  handler: async (ctx, args) => {
    if (args.search === "") {
      return await ctx.db.query("podcasts").order("desc").collect();
    }

    const authorSearch = await ctx.db
      .query("podcasts")
      .withSearchIndex("search_author", (q) => q.search("author", args.search))
      .take(10);

    if (authorSearch.length > 0) {
      return authorSearch;
    }

    const titleSearch = await ctx.db
      .query("podcasts")
      .withSearchIndex("search_title", (q) =>
        q.search("podcastTitle", args.search)
      )
      .take(10);

    if (titleSearch.length > 0) {
      return titleSearch;
    }

    return await ctx.db
      .query("podcasts")
      .withSearchIndex("search_body", (q) =>
        q.search("podcastDescription" as any, args.search) || q.search("podcastTitle" as any, args.search)
      )
      .take(10);
  },
});

// this mutation will update the views of the podcast.
export const updatePodcastViews = mutation({
  args: {
    podcastId: v.id("podcasts"),
  },
  // Counts each signed-in listener once per podcast, so repeated plays (or scripted
  // calls) cannot inflate the number.
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const podcast = await ctx.db.get(args.podcastId);

    if (!podcast) {
      throw new ConvexError("Podcast not found");
    }

    const alreadyCounted = await ctx.db
      .query("podcastViews")
      .withIndex("by_podcast_viewer", (q) =>
        q.eq("podcastId", podcast._id).eq("viewerId", identity.subject)
      )
      .unique();

    if (alreadyCounted) return;

    await ctx.db.insert("podcastViews", {
      podcastId: podcast._id,
      viewerId: identity.subject,
    });
    await ctx.db.patch(podcast._id, { views: podcast.views + 1 });
  },
});

// this mutation will delete the podcast. Only the author can delete it.
export const deletePodcast = mutation({
  args: {
    podcastId: v.id("podcasts"),
  },
  handler: async (ctx, args) => {
    const podcast = await getOwnedPodcast(ctx, args.podcastId);

    // Use the file ids stored on the podcast, never ids supplied by the client.
    await deleteStoredFile(ctx, podcast.imageStorageId);
    await deleteStoredFile(ctx, podcast.audioStorageId);

    const views = await ctx.db
      .query("podcastViews")
      .withIndex("by_podcast_viewer", (q) => q.eq("podcastId", podcast._id))
      .collect();
    await Promise.all(views.map((view) => ctx.db.delete(view._id)));

    await ctx.db.delete(podcast._id);
  },
});

// Update podcast mutation. Only the author can update it; omitted fields are unchanged.
export const updatePodcast = mutation({
  args: {
    podcastId: v.id("podcasts"),
    podcastTitle: v.optional(v.string()),
    podcastDescription: v.optional(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const podcast = await getOwnedPodcast(ctx, args.podcastId);

    const updates: {
      podcastTitle?: string;
      podcastDescription?: string;
      imageStorageId?: Id<"_storage">;
      imageUrl?: string;
    } = {};

    if (args.podcastTitle !== undefined) {
      const podcastTitle = args.podcastTitle.trim();
      if (!podcastTitle) throw new ConvexError("Title cannot be empty");
      updates.podcastTitle = podcastTitle;
    }

    if (args.podcastDescription !== undefined) {
      const podcastDescription = args.podcastDescription.trim();
      if (!podcastDescription) throw new ConvexError("Description cannot be empty");
      updates.podcastDescription = podcastDescription;
    }

    const replacesImage =
      args.imageStorageId !== undefined &&
      args.imageStorageId !== podcast.imageStorageId;

    if (replacesImage) {
      // getOwnedPodcast verified the caller is the author (authorId === caller).
      await attachPendingFile(ctx, args.imageStorageId!, podcast.authorId, "image");
      const imageUrl = await ctx.storage.getUrl(args.imageStorageId!);
      if (!imageUrl) throw new ConvexError("Thumbnail file not found");
      updates.imageStorageId = args.imageStorageId;
      updates.imageUrl = imageUrl;
    }

    if (Object.keys(updates).length === 0) {
      throw new ConvexError("No fields to update");
    }

    await ctx.db.patch(podcast._id, updates);

    // Remove the old thumbnail only after the podcast points at the new one.
    if (replacesImage) {
      await deleteStoredFile(ctx, podcast.imageStorageId);
    }
  },
});