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
    }),
    tasks: defineTable({
        _id: v.string(),
        isCompleted: v.boolean(),
        text: v.string(),
    })
});
