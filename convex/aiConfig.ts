// AI feature settings shared by the server (convex/*) and the client (components/*).
// Keep this file free of server-only imports so the client can import it.

export type AiFeature = "script" | "audio" | "thumbnail";

// Credits charged per successful generation (refunded if the generation fails).
export const AI_CREDIT_COSTS: Record<AiFeature, number> = {
  script: 1,
  audio: 2,
  thumbnail: 2,
};

// Free credits each user gets per day (UTC). Override with AI_DAILY_CREDITS_PER_USER.
export const DEFAULT_DAILY_CREDITS_PER_USER = 10;

// Provider input limits.
export const MAX_TTS_INPUT_LENGTH = 4096; // OpenAI tts-1 input limit (characters)
export const MAX_IMAGE_PROMPT_LENGTH = 1000;

// AI script writer options.
export const MIN_TOPIC_LENGTH = 3;
export const MAX_TOPIC_LENGTH = 300;

export const SCRIPT_TONES = [
  "casual",
  "educational",
  "storytelling",
  "news",
  "funny",
  "inspirational",
] as const;
export type ScriptTone = (typeof SCRIPT_TONES)[number];

// Word targets stay well under MAX_TTS_INPUT_LENGTH (~6 characters per word).
export const SCRIPT_LENGTHS = {
  short: { label: "Short (~1 min)", words: 150 },
  medium: { label: "Medium (~2 min)", words: 300 },
  long: { label: "Long (~4 min)", words: 550 },
} as const;
export type ScriptLength = keyof typeof SCRIPT_LENGTHS;

// Podcast tags.
export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 30;

// Normalizes tags: trimmed, lowercase, no leading "#", unique, limited in count/length.
export const normalizeTags = (tags: readonly string[]): string[] => {
  const unique = new Set<string>();
  for (const tag of tags) {
    const clean = tag.trim().replace(/^#+/, "").trim().toLowerCase().slice(0, MAX_TAG_LENGTH).trim();
    if (clean) unique.add(clean);
    if (unique.size === MAX_TAGS) break;
  }
  return Array.from(unique); // (spread of a Set needs a newer TS target than this project's)
};
