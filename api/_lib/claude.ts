// Claude (Anthropic), for the team's drafting tools only: Review > Add claims, Requests and the
// accuracy test. Off unless CLAUDE_TEAM_DRAFTS=true and ANTHROPIC_API_KEY are both set in Vercel.
//
// What it is never used for:
//   - Visitor features (Ask answers, screenshots, simpler words, translations, submitted claims) and the
//     nightly job. They check geminiReady(), which is false whenever this is on.
//   - Text a visitor typed. isVisitorsText() blocks it in api/team-draft.ts, and api/team-tools.ts
//     leaves people's requests out of the batch.
// Every draft still waits for a team member. An adult has to own the Anthropic account.
//
// Models: Haiku 5.5 drafts, and Sonnet 5.6 (a different, stronger model) checks. Prices below are from
// Anthropic's pricing page, checked Dec 27, 2026. There is no free tier.
import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import type { GenFn, GenRequest, GenResult } from "./gemini.js";

export const CLAUDE_DRAFT_MODEL = "claude-haiku-5-5";
export const CLAUDE_CHECKER_MODEL = "claude-sonnet-5-6";

/** US dollars per million tokens: [input, output]. */
export const CLAUDE_PRICES: Record<string, [number, number]> = {
  [CLAUDE_DRAFT_MODEL]: [0.1, 0.5],
  [CLAUDE_CHECKER_MODEL]: [2, 10],
};
/** Haiku 5.5 costs 5 times as much when one prompt is longer than this. */
const HAIKU_LONG_PROMPT = 100_000;

/** Null when the model isn't a Claude model. */
export function claudeCostUsd(model: string, u: { input: number; output: number }): number | null {
  const price = CLAUDE_PRICES[model];
  if (!price) return null;
  const times = model === CLAUDE_DRAFT_MODEL && u.input > HAIKU_LONG_PROMPT ? 5 : 1;
  return Math.round((u.input * price[0] + u.output * price[1]) * times) / 1e6;
}

export const claudeReady = () => process.env.CLAUDE_TEAM_DRAFTS === "true" && Boolean(process.env.ANTHROPIC_API_KEY);

/** Room for the model's thinking, which counts toward max_tokens on top of the answer itself. */
const THINKING_ROOM = 8_000;

/** Pure: the request sent to Anthropic. Only the prompt goes out, with nothing about who asked. */
export function claudeRequest(req: GenRequest): Anthropic.MessageCreateParamsNonStreaming {
  if (req.image || req.googleSearch) throw new Error("Claude is only used for the team's drafts, not for pictures or web search.");
  return {
    model: req.model,
    max_tokens: req.maxTokens * 2 + THINKING_ROOM,
    system: req.system,
    messages: [{ role: "user", content: req.prompt }],
    output_config: {
      effort: req.thinking === "low" ? "medium" : "low",
      ...(req.jsonSchema ? { format: { type: "json_schema" as const, schema: transformJSONSchema(req.jsonSchema as Parameters<typeof transformJSONSchema>[0]) as Record<string, unknown> } } : {}),
    },
  };
}

/** Pure: Anthropic's answer in the shape the rest of the app reads. */
export function fromClaude(res: Pick<Anthropic.Message, "content" | "stop_reason" | "usage">): GenResult {
  const reason = res.stop_reason as string | null;
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : []));
  return {
    text: text.join(""),
    finishReason: reason === "end_turn" ? "STOP" : reason === "refusal" ? "SAFETY" : (reason ?? "unknown").toUpperCase(),
    blockReason: null,
    web: [],
    usage: { input_tokens: res.usage.input_tokens, output_tokens: res.usage.output_tokens },
  };
}

export function makeClaudeGen(): GenFn {
  if (!claudeReady()) throw new Error("Claude isn't turned on for team drafts.");
  // The SDK itself waits and retries when Anthropic is busy or asks it to slow down.
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 2 });
  return async (req) => fromClaude(await client.messages.create(claudeRequest(req)));
}

/** A short, plain sentence for a failed Claude call. Null when the error isn't from Anthropic. */
export function friendlyClaudeError(e: unknown): string | null {
  if (!(e instanceof Anthropic.APIError)) return null;
  if (e instanceof Anthropic.APIConnectionTimeoutError) return "Claude took more than a minute to answer one step.";
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return "Anthropic didn't accept the API key. Check ANTHROPIC_API_KEY in Vercel.";
  if (e.status === 402 || /credit balance/i.test(e.message)) return "The Anthropic account is out of credit. Its owner can add more in the Claude Console.";
  if (e instanceof Anthropic.RateLimitError) return "Anthropic's limit for this account was reached.";
  if (e instanceof Anthropic.NotFoundError) return "The Claude model MedCheck asked for isn't available to this API key.";
  if ((e.status ?? 0) >= 500) return "Claude had a problem on Anthropic's side.";
  return "Claude didn't answer.";
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Pure: true when a claim is word for word something a visitor sent in. */
export const isVisitorsText = (claim: string, requests: string[]) => requests.some((r) => plain(r) === plain(claim));
export const VISITORS_TEXT =
  "A visitor typed this, and visitors' words aren't sent to the AI. Write the health claim in your own words, leave out anything personal, and draft that instead.";
