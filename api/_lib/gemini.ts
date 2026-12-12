// Google's Gemini API, the AI behind every MedCheck AI feature: the drafter, the checker, search
// answers, the chat, the weekly job and the accuracy test. The key comes from GEMINI_API_KEY (a
// Vercel environment variable), never from the repo.
//
// Models (change with GEMINI_MODEL and GEMINI_CHECKER_MODEL, then re-run the accuracy test):
//   - Drafter: gemini-3.1-flash-lite, the cheapest Gemini model that new API keys can use, with
//     thinking at its lowest. (Google closed gemini-2.5-flash-lite to new users; keys that used it
//     before can still pick it with GEMINI_MODEL.) Google lists May 7, 2027 as the earliest shutdown
//     date for 3.1 Flash-Lite, with 3.5 Flash-Lite as its replacement: before then, set
//     GEMINI_MODEL=gemini-3.5-flash-lite and GEMINI_CHECKER_MODEL=gemini-3.8-flash, and re-run the test.
//   - Checker: gemini-3.5-flash-lite, a different and newer model than the drafter, so the check
//     isn't the same model agreeing with itself.
// Model availability checked Dec 12, 2026 on Google's Gemini models and deprecations pages.
//
// Prices below are Google's paid-tier list prices, checked Dec 12, 2026 on the Gemini API pricing
// page. On Google's free tier these calls cost nothing (within its daily limits), but the spending
// caps still count these prices, so the caps keep working if the team moves to the paid tier.
// On the free tier Google may use what is sent to improve its products.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { z } from "zod";

/** US dollars per million tokens: [input, output]. Thinking tokens are billed as output. */
export const GEMINI_PRICES: Record<string, [number, number]> = {
  "gemini-2.5-flash-lite": [0.1, 0.4],
  "gemini-3.1-flash-lite": [0.25, 1.5],
  "gemini-3.5-flash-lite": [0.3, 2.5],
  // Gemini 3.8 Flash is $0.75 / $3.75 until Dec 31, 2026 and $1.50 / $7.50 from Jan 1, 2027.
  "gemini-3.8-flash": [1.5, 7.5],
};
export const DEFAULT_DRAFT_MODEL = "gemini-3.1-flash-lite";
export const DEFAULT_CHECKER_MODEL = "gemini-3.5-flash-lite";

const pick = (name: string, fallback: string) => {
  const m = (process.env[name] ?? "").trim();
  return m in GEMINI_PRICES ? m : fallback;
};
export const draftModel = () => pick("GEMINI_MODEL", DEFAULT_DRAFT_MODEL);
export const checkerModel = () => pick("GEMINI_CHECKER_MODEL", DEFAULT_CHECKER_MODEL);

/** A short, plain sentence for a failed Gemini call, instead of Google's raw JSON. */
export function friendlyGeminiError(e: unknown): string {
  const err = e as { status?: number; name?: string; message?: string } | null;
  const msg = String(err?.message ?? "");
  const code = Number(err?.status) || Number((msg.match(/"code"\s*:\s*(\d{3})/) ?? [])[1]) || 0;
  if (err?.name === "TimeoutError" || err?.name === "AbortError" || /timed? ?out|aborted/i.test(msg))
    return "Gemini took too long to answer.";
  if (code === 404 || /NOT_FOUND|no longer available/i.test(msg))
    return "The Gemini model MedCheck asked for isn't available to this API key.";
  if (code === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg))
    return "This Gemini key has reached Google's limit for now. Wait a minute, or try again tomorrow if the daily limit is used up.";
  if (code === 401 || code === 403 || /API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg))
    return "Google didn't accept the Gemini API key. Check GEMINI_API_KEY in Vercel.";
  if (code >= 500) return "Gemini had a problem on Google's side.";
  if (/GEMINI_API_KEY isn't set/.test(msg)) return "GEMINI_API_KEY isn't set in Vercel.";
  return "Gemini didn't answer.";
}

export type TokenUsage = { input_tokens: number; output_tokens: number };

export function geminiCostUsd(model: string, u: { input: number; output: number }): number {
  const [pin, pout] = GEMINI_PRICES[model] ?? GEMINI_PRICES["gemini-3.8-flash"];
  return Math.round((u.input * pin / 1e6 + u.output * pout / 1e6) * 1e6) / 1e6;
}

/** One web result from Google Search grounding. uri is Google's redirect link, not the page itself. */
export type GroundingWeb = { uri: string; title: string; domain: string };

export type GenRequest = {
  model: string;
  system: string;
  prompt: string;
  maxTokens: number;
  /** JSON Schema the answer must follow. Left out, the answer is plain text. */
  jsonSchema?: unknown;
  /** Grounding with Google Search. Can't be combined with jsonSchema on Gemini 2.5 models. */
  googleSearch?: boolean;
  /** "off" (or "minimal" on Gemini 3 models, which can't turn thinking fully off) or "low". */
  thinking?: "off" | "low";
  /** One picture sent with the prompt (the screenshot checker). Base64, no data: prefix. */
  image?: { mimeType: string; data: string };
};
export type GenResult = {
  text: string;
  finishReason: string | null;
  blockReason: string | null;
  web: GroundingWeb[];
  usage: TokenUsage;
};
/** One Gemini call. Tests pass a fake; the server uses makeGen(). */
export type GenFn = (req: GenRequest) => Promise<GenResult>;

/** Finish reasons that mean the model declined or was stopped by a safety filter. */
export const DECLINED = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "LANGUAGE", "ESCALATION", "PUP_LIMITED_DISABLED"]);

export function makeGen(apiKey = process.env.GEMINI_API_KEY): GenFn {
  if (!apiKey) throw new Error("GEMINI_API_KEY isn't set.");
  const ai = new GoogleGenAI({ apiKey });
  return async (req) => {
    const gemini3 = !req.model.startsWith("gemini-2");
    const thinkingConfig = gemini3
      ? { thinkingLevel: req.thinking === "low" ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL }
      : { thinkingBudget: req.thinking === "low" ? 1024 : 0 };
    const res = await ai.models.generateContent({
      model: req.model,
      contents: req.image
        ? [{ role: "user", parts: [{ inlineData: { mimeType: req.image.mimeType, data: req.image.data } }, { text: req.prompt }] }]
        : req.prompt,
      config: {
        systemInstruction: req.system,
        maxOutputTokens: req.maxTokens,
        // Google advises leaving Gemini 3 models at their default temperature.
        ...(gemini3 ? {} : { temperature: 0 }),
        thinkingConfig,
        ...(req.jsonSchema ? { responseMimeType: "application/json", responseJsonSchema: req.jsonSchema } : {}),
        ...(req.googleSearch ? { tools: [{ googleSearch: {} }] } : {}),
        abortSignal: AbortSignal.timeout(60_000),
      },
    });
    const c = res.candidates?.[0];
    const u = res.usageMetadata;
    return {
      text: res.text ?? "",
      finishReason: c?.finishReason ? String(c.finishReason) : null,
      blockReason: res.promptFeedback?.blockReason ? String(res.promptFeedback.blockReason) : null,
      web: (c?.groundingMetadata?.groundingChunks ?? [])
        .map((g) => g.web)
        .filter((w): w is NonNullable<typeof w> => Boolean(w?.uri))
        .map((w) => ({ uri: w.uri!, title: w.title ?? "", domain: w.domain ?? w.title ?? "" })),
      usage: {
        input_tokens: (u?.promptTokenCount ?? 0) + (u?.toolUsePromptTokenCount ?? 0),
        output_tokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      },
    };
  };
}

/** Zod schema to the JSON Schema Gemini reads: "null" goes in the type list instead of anyOf. */
export function toGeminiSchema(schema: z.ZodType): unknown {
  const fix = (n: unknown): unknown => {
    if (Array.isArray(n)) return n.map(fix);
    if (!n || typeof n !== "object") return n;
    const o = { ...(n as Record<string, unknown>) };
    delete o.$schema;
    if (Array.isArray(o.anyOf) && o.anyOf.length === 2) {
      const [a, b] = o.anyOf as Record<string, unknown>[];
      const other = a?.type === "null" ? b : b?.type === "null" ? a : null;
      if (other && typeof other.type === "string") {
        delete o.anyOf;
        return fix({ ...o, ...other, type: [other.type, "null"] });
      }
    }
    for (const k of Object.keys(o)) o[k] = fix(o[k]);
    return o;
  };
  return fix(z.toJSONSchema(schema));
}
