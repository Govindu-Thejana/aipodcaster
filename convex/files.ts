import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, mutation } from "./_generated/server";
import type { ActionCtx, MutationCtx } from "./_generated/server";
import { requireIdentity } from "./helpers";
import { detectImageMimeType } from "./id3";
import { MAX_IMAGE_UPLOAD_BYTES, MAX_IMAGE_UPLOAD_LABEL } from "./uploadLimits";

// File lifecycle:
//   1. A generated or uploaded file is stored and recorded in `pendingFiles` (owner + kind).
//   2. Regenerating/re-uploading deletes the pending file it replaces.
//   3. createPodcast/updatePodcast attach pending files (remove the pending record).
//   4. A cron deletes pending files that were never attached (see crons.ts).

const PENDING_FILE_TTL_MS = 24 * 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 200;

type FileKind = Doc<"pendingFiles">["kind"];
const fileKind = v.union(v.literal("audio"), v.literal("image"));

const getPendingFile = (ctx: MutationCtx, storageId: Id<"_storage">) =>
  ctx.db
    .query("pendingFiles")
    .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
    .unique();

const isAttachedToPodcast = async (ctx: MutationCtx, storageId: Id<"_storage">) => {
  const asAudio = await ctx.db
    .query("podcasts")
    .withIndex("by_audioStorageId", (q) => q.eq("audioStorageId", storageId))
    .first();
  if (asAudio) return true;

  const asImage = await ctx.db
    .query("podcasts")
    .withIndex("by_imageStorageId", (q) => q.eq("imageStorageId", storageId))
    .first();
  return asImage !== null;
};

const deletePendingFile = async (ctx: MutationCtx, pending: Doc<"pendingFiles">) => {
  if (await ctx.db.system.get(pending.storageId)) {
    await ctx.storage.delete(pending.storageId);
  }
  await ctx.db.delete(pending._id);
};

// Attaches a pending file to a podcast being created/updated. Throws unless the file
// is a pending file of the expected kind owned by `ownerId`.
export const attachPendingFile = async (
  ctx: MutationCtx,
  storageId: Id<"_storage">,
  ownerId: string,
  kind: FileKind
) => {
  const pending = await getPendingFile(ctx, storageId);

  if (!pending || pending.ownerId !== ownerId || pending.kind !== kind) {
    throw new ConvexError(
      kind === "audio"
        ? "Please generate the podcast audio again"
        : "Please add the thumbnail again"
    );
  }

  await ctx.db.delete(pending._id);
};

// Returns a short-lived URL the signed-in client can upload a file to.
// Uploaded files must then be confirmed with `confirmImageUpload`.
export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireIdentity(ctx);

    return await ctx.storage.generateUploadUrl();
  },
});

// Records a stored file as pending for its owner and returns its URL.
// Refuses files that are already pending or attached to a podcast, so a caller can
// never claim (and later cause deletion of) someone else's file.
export const registerPendingFile = internalMutation({
  args: { storageId: v.id("_storage"), ownerId: v.string(), kind: fileKind },
  handler: async (ctx, { storageId, ownerId, kind }) => {
    if ((await getPendingFile(ctx, storageId)) || (await isAttachedToPodcast(ctx, storageId))) {
      throw new ConvexError("This file is already in use");
    }

    const url = await ctx.storage.getUrl(storageId);
    if (!url) {
      throw new ConvexError("Uploaded file not found");
    }

    await ctx.db.insert("pendingFiles", { storageId, ownerId, kind });
    return url;
  },
});

// Deletes the owner's pending file that a newer one replaces. Ignores files that are
// not pending, belong to someone else, or are of a different kind.
export const releaseReplacedFile = internalMutation({
  args: { storageId: v.id("_storage"), ownerId: v.string(), kind: fileKind },
  handler: async (ctx, { storageId, ownerId, kind }) => {
    const pending = await getPendingFile(ctx, storageId);

    if (pending && pending.ownerId === ownerId && pending.kind === kind) {
      await deletePendingFile(ctx, pending);
    }
  },
});

// Deletes a pending file (and its stored data) if it exists.
export const discardPendingFile = internalMutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    const pending = await getPendingFile(ctx, storageId);
    if (pending) {
      await deletePendingFile(ctx, pending);
    }
  },
});

export interface StoredFile {
  storageId: Id<"_storage">;
  url: string;
}

// Stores a file produced on the server (AI audio/thumbnail) as a pending file for the
// signed-in user, replacing their previous pending file of the same kind if given.
// (Explicit return types avoid circular type inference through `internal`.)
export const storeGeneratedFile = async (
  ctx: ActionCtx,
  args: { blob: Blob; ownerId: string; kind: FileKind; replaces?: Id<"_storage"> }
): Promise<StoredFile> => {
  const storageId = await ctx.storage.store(args.blob);
  const url: string = await ctx.runMutation(internal.files.registerPendingFile, {
    storageId,
    ownerId: args.ownerId,
    kind: args.kind,
  });

  if (args.replaces && args.replaces !== storageId) {
    await ctx.runMutation(internal.files.releaseReplacedFile, {
      storageId: args.replaces,
      ownerId: args.ownerId,
      kind: args.kind,
    });
  }

  return { storageId, url };
};

// Validates a custom thumbnail the client uploaded via `generateUploadUrl`.
// Client-side checks (lib/image.ts) are for UX only; these are the enforced rules.
export const confirmImageUpload = action({
  args: {
    storageId: v.id("_storage"),
    replaces: v.optional(v.id("_storage")),
  },
  handler: async (ctx, { storageId, replaces }): Promise<StoredFile> => {
    const identity = await requireIdentity(ctx);

    // Claim the file first: this refuses files used by a podcast or another upload,
    // so the validation below can never delete someone else's file.
    const url: string = await ctx.runMutation(internal.files.registerPendingFile, {
      storageId,
      ownerId: identity.subject,
      kind: "image",
    });

    const file = await ctx.storage.get(storageId);
    const header = file ? new Uint8Array(await file.slice(0, 8).arrayBuffer()) : null;

    const error = !file
      ? "Uploaded file not found"
      : file.size > MAX_IMAGE_UPLOAD_BYTES
        ? `Image must be ${MAX_IMAGE_UPLOAD_LABEL} or smaller`
        : !detectImageMimeType(header!)
          ? "Only JPEG and PNG images are supported"
          : null;

    if (error) {
      await ctx.runMutation(internal.files.discardPendingFile, { storageId });
      throw new ConvexError(error);
    }

    // Only remove the previous thumbnail once the new one is known to be valid.
    if (replaces && replaces !== storageId) {
      await ctx.runMutation(internal.files.releaseReplacedFile, {
        storageId: replaces,
        ownerId: identity.subject,
        kind: "image",
      });
    }

    return { storageId, url };
  },
});

// Cron job: deletes pending files older than 24 hours (abandoned forms).
export const deleteAbandonedFiles = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - PENDING_FILE_TTL_MS;
    const expired = await ctx.db
      .query("pendingFiles")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", cutoff))
      .take(CLEANUP_BATCH_SIZE);

    for (const pending of expired) {
      await deletePendingFile(ctx, pending);
    }

    return { deleted: expired.length };
  },
});
