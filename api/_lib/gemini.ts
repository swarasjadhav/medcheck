// Google's Gemini API, the AI behind every MedCheck AI feature: the drafter, the checker, search
// answers, the chat, the drafting jobs and the accuracy test. The key comes from GEMINI_API_KEY (a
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
//
// PAUSED since Dec 27, 2026. Google's Gemini API terms (https://ai.google.dev/gemini-api/terms) don't
// allow apps that people under 18 are likely to use, and MedCheck is for teens too. So no Gemini call is
// made unless GEMINI_ENABLED=true is set, on top of the key and the other AI switches. This covers
// everything, including the team-only tools that AI_ANSWERS_ENABLED and AI_CRON_ENABLED don't stop.
// Don't turn it back on unless Google's terms change. The team's drafting tools can use Claude instead
// (claude.ts): makeGen(), draftModel() and checkerModel() pick it when CLAUDE_TEAM_DRAFTS=true.
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { z } from "zod";
import { CLAUDE_CHECKER_MODEL, CLAUDE_DRAFT_MODEL, claudeCostUsd, claudePublicReady, claudeReady, friendlyClaudeError, makeClaudeGen } from "./claude.js";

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
export const draftModel = () => claudeReady() ? CLAUDE_DRAFT_MODEL : pick("GEMINI_MODEL", DEFAULT_DRAFT_MODEL);
export const checkerModel = () => claudeReady() ? CLAUDE_CHECKER_MODEL : pick("GEMINI_CHECKER_MODEL", DEFAULT_CHECKER_MODEL);

/** The call ran past its time limit (Gemini slow, or the connection to Google stalled). */
export function isTimeout(e: unknown): boolean {
  const err = e as { name?: string; message?: string } | null;
  return err?.name === "TimeoutError" || err?.name === "AbortError" || /timed? ?out|aborted/i.test(String(err?.message ?? ""));
}

/** Google's own servers had a problem (5xx). Usually passes in a minute. */
export function isGoogleServerError(e: unknown): boolean {
  const err = e as { status?: number; message?: string } | null;
  const msg = String(err?.message ?? "");
  const code = Number(err?.status) || Number((msg.match(/"code"\s*:\s*(\d{3})/) ?? [])[1]) || 0;
  return code >= 500 || /UNAVAILABLE|overloaded|INTERNAL/.test(msg);
}

/** A short, plain sentence for a failed Gemini call, instead of Google's raw JSON. */
export function friendlyGeminiError(e: unknown): string {
  const claude = friendlyClaudeError(e);
  if (claude) return claude;
  const err = e as { status?: number; name?: string; message?: string } | null;
  const msg = String(err?.message ?? "");
  const code = Number(err?.status) || Number((msg.match(/"code"\s*:\s*(\d{3})/) ?? [])[1]) || 0;
  if (isTimeout(e)) return "Gemini took more than a minute to answer one step.";
  if (code === 404 || /NOT_FOUND|no longer available/i.test(msg))
    return "The Gemini model MedCheck asked for isn't available to this API key.";
  if ((code === 429 || /RESOURCE_EXHAUSTED/.test(msg)) && /PerDay|per day|daily/i.test(msg))
    return "This Gemini key has used up Google's free requests for today. Google resets them at midnight Pacific time (2 AM Central).";
  if (code === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(msg))
    return "Google's per-minute limit for this Gemini key was reached.";
  if (code === 401 || code === 403 || /API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg))
    return "Google didn't accept the Gemini API key. Check GEMINI_API_KEY in Vercel.";
  if (code >= 500) return "Gemini had a problem on Google's side.";
  if (/GEMINI_API_KEY isn't set/.test(msg)) return "GEMINI_API_KEY isn't set in Vercel.";
  return "Gemini didn't answer.";
}

export type TokenUsage = { input_tokens: number; output_tokens: number };

export function geminiCostUsd(model: string, u: { input: number; output: number }): number {
  const claude = claudeCostUsd(model, u);
  if (claude !== null) return claude;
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

// ---------------------------------------------------------------------------------------------
// Staying under Google's limits.
//
// Google no longer publishes the free tier's limits; they show in AI Studio for each key. One
// report measured 15 requests a minute and 500 a day for each Flash-Lite model on the free tier
// (dev.to, Sep 2026; not confirmed by Google). So by default calls to the same model start at
// least GEMINI_MIN_GAP_MS apart (4,500 ms, about 13 a minute). Set GEMINI_MIN_GAP_MS=0 on the
// paid tier. When Google still answers "too many requests" (429), the call waits as long as Google
// asks (or 20, 40 then 60 seconds) and tries again, up to 3 times. A daily limit is not retried.

/** When each model may next be called, shared by every call in this server instance. */
const nextSlot = new Map<string, number>();
export const resetPacing = () => nextSlot.clear();

const minGapMs = () => {
  const v = Number(process.env.GEMINI_MIN_GAP_MS);
  return Number.isFinite(v) && v >= 0 ? v : 4500;
};

/** True for Google's "too many requests" answer. */
export function isRateLimit(e: unknown): boolean {
  const err = e as { status?: number; message?: string } | null;
  return Number(err?.status) === 429 || /"code"\s*:\s*429|RESOURCE_EXHAUSTED/.test(String(err?.message ?? ""));
}
/** True when the limit hit is the day's, which waiting a minute won't fix. */
export const isDailyLimit = (e: unknown) => isRateLimit(e) && /PerDay|per day|daily/i.test(String((e as Error)?.message ?? ""));

/** How long Google asks us to wait, in ms, if it says. */
export function retryDelayMs(e: unknown): number | null {
  const msg = String((e as Error)?.message ?? "");
  const m = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) ?? msg.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
  return m ? Math.ceil(Number(m[1]) * 1000) : null;
}

export type PaceOptions = {
  /** Most total time to spend waiting on retries. Keep it under the function's time limit. */
  retryBudgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

/** Wraps a GenFn so calls are spaced out and "too many requests" answers are retried. */
export function paced(inner: GenFn, opts: PaceOptions = {}): GenFn {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const budget = opts.retryBudgetMs ?? 45_000;
  return async (req) => {
    let waited = 0;
    for (let attempt = 0; ; attempt++) {
      const gap = minGapMs();
      if (gap > 0) {
        const t = now();
        const slot = Math.max(t, nextSlot.get(req.model) ?? 0);
        nextSlot.set(req.model, slot + gap);
        if (slot > t) await sleep(slot - t);
      }
      try {
        return await inner(req);
      } catch (e) {
        // A slow call (timeout) is tried once more after a short pause. Google's servers being busy
        // (503 "high demand") usually passes within a minute, so that is tried up to three more times,
        // waiting longer each time, as long as the wait fits in the time budget.
        const busy = isGoogleServerError(e);
        if ((busy || isTimeout(e)) && (attempt === 0 || (busy && attempt < 3))) {
          const pause = [5_000, 10_000, 20_000][attempt];
          if (waited + pause <= budget) {
            waited += pause;
            await sleep(pause);
            continue;
          }
        }
        if (!isRateLimit(e) || isDailyLimit(e) || attempt >= 3) throw e;
        const wait = Math.min(retryDelayMs(e) ?? 20_000 * (attempt + 1), 60_000);
        if (waited + wait > budget) throw e;
        waited += wait;
        // Nobody else should call this model while we wait.
        nextSlot.set(req.model, Math.max(nextSlot.get(req.model) ?? 0, now() + wait));
        await sleep(wait);
      }
    }
  };
}

/** True only when Gemini is deliberately switched on and has a key. Off by default; see the top of this file.
 *  Also false while Claude is on, so no other visitor feature can reach Claude through makeGen(). */
export const geminiReady = () => !claudeReady() && !claudePublicReady() && process.env.GEMINI_ENABLED === "true" && Boolean(process.env.GEMINI_API_KEY);
/** For the team-only tools: whichever AI service is switched on. */
export const teamAiReady = () => claudeReady() || geminiReady();
export const GEMINI_PAUSED = "MedCheck's AI is paused while the team chooses a new AI service.";

export function makeGen(apiKey = process.env.GEMINI_API_KEY, pace: PaceOptions = {}): GenFn {
  if (claudeReady()) return makeClaudeGen();
  if (claudePublicReady() || process.env.GEMINI_ENABLED !== "true") throw new Error(GEMINI_PAUSED);
  if (!apiKey) throw new Error("GEMINI_API_KEY isn't set.");
  return paced(rawGen(apiKey), pace);
}

function rawGen(apiKey: string): GenFn {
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
        // A fixed seed asks the model to give the same answer to the same question where it can, so
        // the same studies get the same notes from one run to the next. (Google calls this best effort.)
        seed: 7,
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
