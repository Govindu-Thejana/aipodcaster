import { ConvexError, v } from "convex/values";

import { internalMutation } from "./_generated/server";

// One-off data migration helpers. These are internal functions: they can only be
// invoked with deployment credentials (`npx convex run`), never from the browser.

export const generateUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

// Replaces a podcast's thumbnail with an already-uploaded file and deletes the old
// one. Used to convert legacy WebP thumbnails to JPEG (cover art in downloads).
export const replaceThumbnail = internalMutation({
  args: {
    podcastId: v.id("podcasts"),
    imageStorageId: v.id("_storage"),
  },
  handler: async (ctx, { podcastId, imageStorageId }) => {
    const podcast = await ctx.db.get(podcastId);
    if (!podcast) throw new ConvexError("Podcast not found");

    const imageUrl = await ctx.storage.getUrl(imageStorageId);
    if (!imageUrl) throw new ConvexError("Uploaded thumbnail not found");

    const oldImageStorageId = podcast.imageStorageId;
    await ctx.db.patch(podcastId, { imageStorageId, imageUrl });

    if (oldImageStorageId !== imageStorageId && (await ctx.db.system.get(oldImageStorageId))) {
      await ctx.storage.delete(oldImageStorageId);
    }
  },
});

// Imports podcasts exported from the old deployment (backup/<name>/podcasts.json).
// Audio/image files must already be uploaded; pass the new storage ids.
// Authors are upserted into `users` by Clerk id so podcasts re-link on sign-in.
export const importPodcasts = internalMutation({
  args: {
    podcasts: v.array(
      v.object({
        podcastTitle: v.string(),
        podcastDescription: v.string(),
        audioStorageId: v.id("_storage"),
        imageStorageId: v.id("_storage"),
        author: v.string(),
        authorId: v.string(),
        authorImageUrl: v.string(),
        voicePrompt: v.string(),
        imagePrompt: v.string(),
        voiceType: v.string(),
        audioDuration: v.number(),
        views: v.number(),
      })
    ),
  },
  handler: async (ctx, { podcasts }) => {
    const existing = await ctx.db.query("podcasts").first();
    if (existing) {
      throw new ConvexError("podcasts table is not empty; refusing to import twice");
    }

    const userIdByClerkId = new Map<string, any>();
    let usersCreated = 0;

    for (const p of podcasts) {
      let userId = userIdByClerkId.get(p.authorId);
      if (!userId) {
        const user = await ctx.db
          .query("users")
          .filter((q) => q.eq(q.field("clerkId"), p.authorId))
          .first();
        if (user) {
          userId = user._id;
        } else {
          // Email is unknown from the public export; it is filled in when the
          // user signs in again / the Clerk webhook sends user.updated.
          userId = await ctx.db.insert("users", {
            clerkId: p.authorId,
            name: p.author,
            imageUrl: p.authorImageUrl,
            email: "",
          });
          usersCreated++;
        }
        userIdByClerkId.set(p.authorId, userId);
      }

      const audioUrl = await ctx.storage.getUrl(p.audioStorageId);
      const imageUrl = await ctx.storage.getUrl(p.imageStorageId);
      if (!audioUrl || !imageUrl) {
        throw new ConvexError(`Missing uploaded file for "${p.podcastTitle}"`);
      }

      await ctx.db.insert("podcasts", { ...p, user: userId, audioUrl, imageUrl });
    }

    return { podcastsImported: podcasts.length, usersCreated };
  },
});

// Recomputes podcast file URLs from their storage ids. Needed after importing a
// snapshot into another deployment, where the stored URLs still point at the source.
export const refreshStorageUrls = internalMutation({
  args: {},
  handler: async (ctx) => {
    let updated = 0;
    const missing: string[] = [];

    for (const podcast of await ctx.db.query("podcasts").collect()) {
      const [audioUrl, imageUrl] = await Promise.all([
        ctx.storage.getUrl(podcast.audioStorageId),
        ctx.storage.getUrl(podcast.imageStorageId),
      ]);
      if (!audioUrl || !imageUrl) {
        missing.push(podcast._id);
        continue;
      }
      if (audioUrl !== podcast.audioUrl || imageUrl !== podcast.imageUrl) {
        await ctx.db.patch(podcast._id, { audioUrl, imageUrl });
        updated++;
      }
    }

    return { updated, missing };
  },
});
