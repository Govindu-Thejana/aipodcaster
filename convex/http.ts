// ===== reference links =====
// https://www.convex.dev/templates (open the link and choose for clerk than you will get the github link mentioned below)
// https://github.dev/webdevcody/thumbnail-critique/blob/6637671d72513cfe13d00cb7a2990b23801eb327/convex/schema.ts

import type { UserJSON, WebhookEvent } from "@clerk/nextjs/server";
import { httpRouter } from "convex/server";
import { Webhook } from "svix";

import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { detectImageMimeType, writeId3Tag } from "./id3";

// Clerk users may sign up without a first name or email (e.g. GitHub, phone).
const getPrimaryEmail = (user: UserJSON) =>
  (
    user.email_addresses.find((e) => e.id === user.primary_email_address_id) ??
    user.email_addresses[0]
  )?.email_address ?? "";

const getDisplayName = (user: UserJSON) =>
  user.first_name || user.username || getPrimaryEmail(user).split("@")[0] || "Anonymous";

const handleClerkWebhook = httpAction(async (ctx, request) => {
  const event = await validateRequest(request);
  if (!event) {
    return new Response("Invalid request", { status: 400 });
  }
  switch (event.type) {
    case "user.created":
      await ctx.runMutation(internal.users.createUser, {
        clerkId: event.data.id,
        email: getPrimaryEmail(event.data),
        imageUrl: event.data.image_url,
        name: getDisplayName(event.data),
      });
      break;
    case "user.updated":
      await ctx.runMutation(internal.users.updateUser, {
        clerkId: event.data.id,
        imageUrl: event.data.image_url,
        email: getPrimaryEmail(event.data),
        name: getDisplayName(event.data),
      });
      break;
    case "user.deleted":
      await ctx.runMutation(internal.users.deleteUser, {
        clerkId: event.data.id as string,
      });
      break;
  }
  return new Response(null, {
    status: 200,
  });
});

// Builds a safe "Title - Author.mp3" download filename.
const contentDisposition = (title: string, author: string) => {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim();
  const base = [clean(title), clean(author)].filter(Boolean).join(" - ") || "podcast";
  const asciiFallback = base.replace(/[^\x20-\x7e]/g, "").trim() || "podcast";
  return `attachment; filename="${asciiFallback}.mp3"; filename*=UTF-8''${encodeURIComponent(`${base}.mp3`)}`;
};

// GET /download?podcastId=<id> — downloads the podcast as an MP3 with its title,
// author and thumbnail embedded (ID3 tags), so music/podcast apps show them.
// Podcasts are public, so no authentication is required.
const downloadPodcast = httpAction(async (ctx, request) => {
  const podcastId = new URL(request.url).searchParams.get("podcastId");
  if (!podcastId) {
    return new Response("Missing podcastId", { status: 400 });
  }

  const podcast = await ctx.runQuery(internal.podcasts.getPodcastForDownload, {
    podcastId,
  });
  if (!podcast) {
    return new Response("Podcast not found", { status: 404 });
  }

  const [audio, image] = await Promise.all([
    ctx.storage.get(podcast.audioStorageId),
    ctx.storage.get(podcast.imageStorageId),
  ]);
  if (!audio) {
    return new Response("Audio file not found", { status: 404 });
  }

  // Cover art is optional: skip it if the thumbnail is missing or not JPEG/PNG.
  const imageData = image ? new Uint8Array(await image.arrayBuffer()) : null;
  const coverMimeType = imageData ? detectImageMimeType(imageData) : null;

  const mp3 = writeId3Tag(new Uint8Array(await audio.arrayBuffer()), {
    title: podcast.podcastTitle,
    artist: podcast.author,
    album: "AIPodcastr",
    genre: "Podcast",
    comment: podcast.podcastDescription,
    cover: imageData && coverMimeType ? { mimeType: coverMimeType, data: imageData } : undefined,
  });

  return new Response(mp3, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Disposition": contentDisposition(podcast.podcastTitle, podcast.author),
      "Cache-Control": "public, max-age=3600",
    },
  });
});

// POST /stripe — Stripe webhooks. Verification and processing run in a Node.js
// action (convex/stripe.ts); errors return 500 so Stripe retries the event.
const handleStripeWebhook = httpAction(async (ctx, request) => {
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing Stripe signature", { status: 400 });
  }

  const payload = await request.text();
  try {
    const { status }: { status: number } = await ctx.runAction(internal.stripe.handleWebhook, {
      payload,
      signature,
    });
    return new Response(null, { status });
  } catch (error) {
    console.error("Stripe webhook processing failed", error);
    return new Response("Webhook processing failed", { status: 500 });
  }
});

const http = httpRouter();

http.route({
  path: "/stripe",
  method: "POST",
  handler: handleStripeWebhook,
});

http.route({
  path: "/clerk",
  method: "POST",
  handler: handleClerkWebhook,
});

http.route({
  path: "/download",
  method: "GET",
  handler: downloadPodcast,
});

const validateRequest = async (
  req: Request
): Promise<WebhookEvent | undefined> => {
  const webhookSecret = process.env.CLERK_WEBHOOK_SECRET;
  if (!webhookSecret) {
    throw new Error("CLERK_WEBHOOK_SECRET is not defined");
  }

  const svixId = req.headers.get("svix-id");
  const svixTimestamp = req.headers.get("svix-timestamp");
  const svixSignature = req.headers.get("svix-signature");
  if (!svixId || !svixTimestamp || !svixSignature) {
    return undefined;
  }

  const payloadString = await req.text();
  try {
    const wh = new Webhook(webhookSecret);
    return wh.verify(payloadString, {
      "svix-id": svixId,
      "svix-timestamp": svixTimestamp,
      "svix-signature": svixSignature,
    }) as unknown as WebhookEvent;
  } catch (error) {
    console.error("Clerk webhook signature verification failed", error);
    return undefined;
  }
};

export default http;
