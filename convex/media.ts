"use node";

import { ConvexError, v } from "convex/values";

import { action } from "./_generated/server";
import { isAiVoice, MAX_IMAGE_PROMPT_LENGTH, MAX_TTS_INPUT_LENGTH } from "./aiConfig";
import type { AiVoice } from "./aiConfig";
import { withAiCredits } from "./aiCredits";
import { decodeGeminiAudio, encodeMp3 } from "./audio";
import { storeGeneratedFile } from "./files";
import type { StoredFile } from "./files";
import {
  findInlineData,
  getGeminiApiKey,
  getModelList,
  postGenerateContent,
  RETRYABLE_STATUSES,
} from "./gemini";
import type { GeminiResponse } from "./gemini";
import { requireIdentity } from "./helpers";
import { detectImageMimeType } from "./id3";

// AI voice (text-to-speech) and thumbnail generation with Gemini.
// Runs in the Node.js runtime for the memory needed to encode long audio to MP3.
//
// Generated files are stored directly on the server (never uploaded by the client) and
// recorded as pending until the podcast is submitted; see convex/files.ts.
// Each generation costs AI credits (convex/aiCredits.ts), refunded if it fails.
//
// Thumbnails: Gemini image models need a Gemini API key with billing enabled (the free
// tier allows no image requests). Until then, or whenever Gemini can't create the image,
// the RapidAPI provider is used if RAPID_API_CHATGPT_42_KEY is set.

const DEFAULT_TTS_MODELS = ["gemini-3.8-flash-tts", "gemini-2.5-flash-preview-tts"];
const DEFAULT_IMAGE_MODELS = ["gemini-2.5-flash-image"];

const AUDIO_FAILED = "Failed to generate audio. Please try again.";
const THUMBNAIL_FAILED = "Failed to generate thumbnail. Please try again.";

const readErrorDetail = async (response: Response) =>
  (await response.text().catch(() => "")).slice(0, 500);

// Returns the speech as MP3, trying each configured model in turn.
export const synthesizeSpeech = async (text: string, voice: AiVoice): Promise<Uint8Array> => {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new ConvexError("AI voices are not available right now.");

  let rateLimited = false;

  for (const model of getModelList("GEMINI_TTS_MODELS", DEFAULT_TTS_MODELS)) {
    const response = await postGenerateContent(apiKey, model, {
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
    });

    if (!response.ok) {
      const detail = await readErrorDetail(response);
      // Rate limited, overloaded, or the model was retired (404): try the next model.
      if (RETRYABLE_STATUSES.has(response.status) || response.status === 404) {
        rateLimited ||= response.status === 429;
        console.warn(`Gemini TTS model ${model} unavailable (${response.status})`, detail);
        continue;
      }
      console.error(`Gemini TTS failed (${model})`, response.status, detail);
      throw new ConvexError(AUDIO_FAILED);
    }

    const data = (await response.json()) as GeminiResponse;
    const audio = findInlineData(data, "audio/");
    if (!audio) {
      console.warn(`Gemini TTS model ${model} returned no audio`, data.candidates?.[0]?.finishReason);
      continue;
    }

    try {
      const pcm = decodeGeminiAudio(Buffer.from(audio.data, "base64"), audio.mimeType);
      if (pcm.samples.length === 0) throw new Error("Empty audio");
      return encodeMp3(pcm);
    } catch (error) {
      console.error(`Could not convert Gemini audio (${model}, ${audio.mimeType})`, error);
    }
  }

  throw new ConvexError(
    rateLimited
      ? "AI voices have reached their usage limit for now. Please try again later."
      : AUDIO_FAILED
  );
};

export interface GeneratedImage {
  bytes: Uint8Array;
  type: string;
}

// Returns null when Gemini can't create the image (no billing, rate limit, refusal, ...).
const generateImageWithGemini = async (prompt: string): Promise<GeneratedImage | null> => {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;

  for (const model of getModelList("GEMINI_IMAGE_MODELS", DEFAULT_IMAGE_MODELS)) {
    const response = await postGenerateContent(apiKey, model, {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["IMAGE"],
        imageConfig: { aspectRatio: "1:1" },
      },
    });

    if (!response.ok) {
      console.warn(
        `Gemini image model ${model} unavailable (${response.status})`,
        await readErrorDetail(response)
      );
      continue;
    }

    const data = (await response.json()) as GeminiResponse;
    const image = findInlineData(data, "image/");
    const bytes = image ? new Uint8Array(Buffer.from(image.data, "base64")) : null;
    const type = bytes && detectImageMimeType(bytes);

    if (bytes && type) return { bytes, type };
    console.warn(`Gemini image model ${model} returned no usable image`, data.candidates?.[0]?.finishReason);
  }

  return null;
};

// Fallback provider: https://rapidapi.com (ChatGPT 42 text-to-image).
const generateImageWithRapidApi = async (prompt: string): Promise<GeneratedImage> => {
  const apiKey = process.env.RAPID_API_CHATGPT_42_KEY?.trim();
  if (!apiKey) {
    console.error("No thumbnail provider available (Gemini failed, RAPID_API_CHATGPT_42_KEY not set)");
    throw new ConvexError(THUMBNAIL_FAILED);
  }

  const response = await fetch("https://chatgpt-42.p.rapidapi.com/texttoimage", {
    method: "POST",
    headers: {
      "x-rapidapi-key": apiKey,
      "x-rapidapi-host": "chatgpt-42.p.rapidapi.com",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: prompt, width: 1024, height: 1024 }),
  });

  if (!response.ok) {
    console.error("RapidAPI thumbnail generation failed", response.status, await readErrorDetail(response));
    throw new ConvexError(THUMBNAIL_FAILED);
  }

  const result = await response.json();
  const imageUrl: unknown = result?.generated_image;
  if (typeof imageUrl !== "string" || !imageUrl) {
    console.error("Unexpected RapidAPI thumbnail response", result);
    throw new ConvexError(THUMBNAIL_FAILED);
  }

  const imageResponse = await fetch(imageUrl);
  if (!imageResponse.ok) {
    console.error("Fetching RapidAPI thumbnail failed", imageResponse.status);
    throw new ConvexError(THUMBNAIL_FAILED);
  }

  const bytes = new Uint8Array(await imageResponse.arrayBuffer());
  if (bytes.byteLength === 0) throw new ConvexError(THUMBNAIL_FAILED);

  // Store with the real image type (detected from the bytes when possible).
  const type =
    detectImageMimeType(bytes) ??
    imageResponse.headers.get("content-type") ??
    "application/octet-stream";

  return { bytes, type };
};

// Gemini first, then the RapidAPI fallback.
export const generateThumbnailImage = async (prompt: string): Promise<GeneratedImage> =>
  (await generateImageWithGemini(prompt)) ?? (await generateImageWithRapidApi(prompt));

export const generateAudioAction = action({
  args: {
    input: v.string(),
    voice: v.string(),
    replaces: v.optional(v.id("_storage")), // previous generated audio to delete
  },
  handler: async (ctx, { voice, input, replaces }): Promise<StoredFile> => {
    const identity = await requireIdentity(ctx);

    // Validate before reserving credits, so invalid requests cost nothing.
    const text = input.trim();

    if (!isAiVoice(voice)) {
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

    return await withAiCredits(ctx, identity.subject, "audio", async () => {
      const mp3 = await synthesizeSpeech(text, voice);

      return await storeGeneratedFile(ctx, {
        blob: new Blob([mp3], { type: "audio/mpeg" }),
        ownerId: identity.subject,
        kind: "audio",
        replaces,
      });
    });
  },
});

export const generateThumbnailAction = action({
  args: {
    prompt: v.string(),
    replaces: v.optional(v.id("_storage")), // previous thumbnail to delete
  },
  handler: async (ctx, { prompt, replaces }): Promise<StoredFile> => {
    const identity = await requireIdentity(ctx);

    // Validate before reserving credits, so invalid requests cost nothing.
    const text = prompt.trim();

    if (!text) {
      throw new ConvexError("Please provide a prompt to generate a thumbnail");
    }
    if (text.length > MAX_IMAGE_PROMPT_LENGTH) {
      throw new ConvexError(
        `Prompt is too long (${text.length} characters). The limit is ${MAX_IMAGE_PROMPT_LENGTH}.`
      );
    }

    return await withAiCredits(ctx, identity.subject, "thumbnail", async () => {
      const image = await generateThumbnailImage(text);

      return await storeGeneratedFile(ctx, {
        blob: new Blob([image.bytes], { type: image.type }),
        ownerId: identity.subject,
        kind: "image",
        replaces,
      });
    });
  },
});
