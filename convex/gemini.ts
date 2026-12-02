import { ConvexError } from "convex/values";

// Minimal Gemini API client (https://ai.google.dev/gemini-api/docs) for JSON output.
// Configuration (Convex environment variables):
//   GEMINI_API_KEY          required
//   GEMINI_MODEL            optional, default "gemini-flash-lite-latest" (largest free tier)
//   GEMINI_FALLBACK_MODEL   optional, default "gemini-flash-latest"; used when the primary
//                           model is overloaded or rate limited

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_MODEL = "gemini-flash-lite-latest";
const DEFAULT_FALLBACK_MODEL = "gemini-flash-latest";

// Overloaded / rate limited / transient errors: try the next model.
const RETRYABLE_STATUSES = new Set([429, 500, 503, 504]);

interface GeminiResponse {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
  }[];
  promptFeedback?: unknown;
}

export const generateGeminiJson = async (request: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Record<string, unknown>;
  temperature?: number;
}): Promise<unknown> => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not set on the Convex deployment");
    throw new ConvexError("AI writing is not available right now.");
  }

  const models = [
    process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL,
    process.env.GEMINI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL,
  ].filter((model, index, all) => all.indexOf(model) === index);

  for (const model of models) {
    const response = await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.systemInstruction }] },
        contents: [{ role: "user", parts: [{ text: request.prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: request.responseSchema,
          temperature: request.temperature ?? 0.9,
          maxOutputTokens: 8192,
        },
      }),
    });

    if (RETRYABLE_STATUSES.has(response.status)) {
      console.warn(`Gemini model ${model} unavailable (${response.status}); trying next model`);
      continue;
    }

    if (!response.ok) {
      console.error(`Gemini request failed (${model})`, response.status, await response.text());
      throw new ConvexError("AI writing failed. Please try again.");
    }

    const data = (await response.json()) as GeminiResponse;
    const candidate = data.candidates?.[0];
    const text = candidate?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";

    if (!text.trim()) {
      console.error("Empty Gemini response", candidate?.finishReason, data.promptFeedback);
      throw new ConvexError(
        "The AI couldn't write about this topic. Please try a different topic."
      );
    }

    try {
      return JSON.parse(text);
    } catch {
      console.error("Gemini returned invalid JSON", candidate?.finishReason);
      throw new ConvexError("AI writing failed. Please try again.");
    }
  }

  throw new ConvexError("The AI is busy right now. Please try again in a minute.");
};
