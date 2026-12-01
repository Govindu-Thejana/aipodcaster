import { ConvexError } from "convex/values";

import type { ActionCtx, MutationCtx, QueryCtx } from "./_generated/server";

// Returns the signed-in user's Clerk identity, or throws if the request is anonymous.
// `identity.subject` is the Clerk user id (stored as `clerkId` / `authorId`).
export async function requireIdentity(ctx: QueryCtx | MutationCtx | ActionCtx) {
  const identity = await ctx.auth.getUserIdentity();

  if (!identity) {
    throw new ConvexError("You must be signed in to do that");
  }

  return identity;
}
