import { ConvexError, v } from "convex/values";

import { action } from "./_generated/server";
import { storeGeneratedFile } from "./files";
import { requireIdentity } from "./helpers";
import { detectImageMimeType } from "./id3";

// Generated files are stored directly on the server (never uploaded by the client) and
// recorded as pending until the podcast is submitted; see convex/files.ts.

// If the text-to-speech or image provider changes, also add its hostname to
// images.remotePatterns in next.config.mjs.

const VOICES = ["alloy", "echo", "fable", "onyx", "nova", "shimmer"];
const MAX_TTS_INPUT_LENGTH = 4096; // OpenAI tts-1 input limit
const MAX_IMAGE_PROMPT_LENGTH = 1000;

export const generateAudioAction = action({
    args: {
        input: v.string(),
        voice: v.string(),
        replaces: v.optional(v.id("_storage")), // previous generated audio to delete
    },
    handler: async (ctx, { voice, input, replaces }) => {
        const identity = await requireIdentity(ctx);

        const text = input.trim();

        if (!VOICES.includes(voice)) {
            throw new ConvexError("Please select a valid AI voice");
        }
        if (!text) {
            throw new ConvexError("Please provide text to generate audio");
        }
        if (text.length > MAX_TTS_INPUT_LENGTH) {
            throw new ConvexError(
                `Text is too long (${text.length} characters). The limit is ${MAX_TTS_INPUT_LENGTH}.`
            );
        }

        const response = await fetch("https://open-ai-text-to-speech1.p.rapidapi.com/", {
            method: "POST",
            headers: {
                "x-rapidapi-key": process.env.RAPID_API_KEY ?? "",
                "x-rapidapi-host": "open-ai-text-to-speech1.p.rapidapi.com",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ model: "tts-1", voice, input: text }),
        });

        // Without this check, an error body (JSON) would be saved as an "mp3".
        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || contentType.includes("json")) {
            console.error("Text-to-speech failed", response.status, await response.text());
            throw new ConvexError("Failed to generate audio. Please try again.");
        }

        const buffer = await response.arrayBuffer();
        if (buffer.byteLength === 0) {
            throw new ConvexError("Failed to generate audio. Please try again.");
        }

        return await storeGeneratedFile(ctx, {
            blob: new Blob([buffer], { type: "audio/mpeg" }),
            ownerId: identity.subject,
            kind: "audio",
            replaces,
        });
    },
});

export const generateThumbnailAction = action({
    args: {
        prompt: v.string(),
        replaces: v.optional(v.id("_storage")), // previous thumbnail to delete
    },
    handler: async (ctx, { prompt, replaces }) => {
        const identity = await requireIdentity(ctx);

        const text = prompt.trim();

        if (!text) {
            throw new ConvexError("Please provide a prompt to generate a thumbnail");
        }
        if (text.length > MAX_IMAGE_PROMPT_LENGTH) {
            throw new ConvexError(
                `Prompt is too long (${text.length} characters). The limit is ${MAX_IMAGE_PROMPT_LENGTH}.`
            );
        }

        const response = await fetch("https://chatgpt-42.p.rapidapi.com/texttoimage", {
            method: "POST",
            headers: {
                "x-rapidapi-key": process.env.RAPID_API_CHATGPT_42_KEY ?? "",
                "x-rapidapi-host": "chatgpt-42.p.rapidapi.com",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ text, width: 1024, height: 1024 }),
        });

        if (!response.ok) {
            console.error("Thumbnail generation failed", response.status, await response.text());
            throw new ConvexError("Failed to generate thumbnail. Please try again.");
        }

        const result = await response.json();
        const imageUrl: unknown = result?.generated_image;

        if (typeof imageUrl !== "string" || !imageUrl) {
            console.error("Unexpected thumbnail API response", result);
            throw new ConvexError("Failed to generate thumbnail. Please try again.");
        }

        const imageResponse = await fetch(imageUrl);
        if (!imageResponse.ok) {
            console.error("Fetching generated thumbnail failed", imageResponse.status);
            throw new ConvexError("Failed to generate thumbnail. Please try again.");
        }

        const image = new Uint8Array(await imageResponse.arrayBuffer());
        if (image.byteLength === 0) {
            throw new ConvexError("Failed to generate thumbnail. Please try again.");
        }

        // Store with the real image type (detected from the bytes when possible).
        const type =
            detectImageMimeType(image) ??
            imageResponse.headers.get("content-type") ??
            "application/octet-stream";

        return await storeGeneratedFile(ctx, {
            blob: new Blob([image], { type }),
            ownerId: identity.subject,
            kind: "image",
            replaces,
        });
    },
});
