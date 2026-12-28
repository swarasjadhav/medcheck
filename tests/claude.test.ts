// Claude is off by default, and with it on every visitor feature but the short summary stays off
// (tests/summary.test.ts covers that one).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { batches, makeAsk, NotesSchema, Refused, SortSchema, SummarySchema } from "../api/_lib/agent.js";
import { claudeReady, claudeRequest, friendlyClaudeError, fromClaude, isVisitorsText } from "../api/_lib/claude.js";
import { checkerModel, draftModel, friendlyGeminiError, geminiCostUsd, geminiReady, makeGen, teamAiReady, toGeminiSchema } from "../api/_lib/gemini.js";

const NAMES = ["CLAUDE_TEAM_DRAFTS", "CLAUDE_PUBLIC_SUMMARIES", "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "GEMINI_ENABLED", "GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_CHECKER_MODEL"];
async function withEnv(env: Record<string, string>, run: () => unknown) {
  const before = NAMES.map((n) => [n, process.env[n]] as const);
  for (const n of NAMES) delete process.env[n];
  Object.assign(process.env, env);
  try { await run(); } finally {
    for (const [n, v] of before) if (v === undefined) delete process.env[n]; else process.env[n] = v;
  }
}
const ON = { CLAUDE_TEAM_DRAFTS: "true", ANTHROPIC_API_KEY: "test-key" };

test("Claude needs both its switch and a key", async () => {
  await withEnv({ ANTHROPIC_API_KEY: "k" }, () => { assert.equal(claudeReady(), false); assert.throws(() => makeGen(), /paused/); });
  await withEnv({ CLAUDE_TEAM_DRAFTS: "true" }, () => assert.equal(teamAiReady(), false));
  await withEnv(ON, () => {
    assert.equal(teamAiReady(), true);
    assert.equal(draftModel(), "claude-haiku-5-5");
    assert.equal(checkerModel(), "claude-sonnet-5-6");
  });
});

test("visitor features stay off while Claude is on, even with Gemini's switch on", async () => {
  await withEnv({ ...ON, GEMINI_ENABLED: "true", GEMINI_API_KEY: "k" }, () => assert.equal(geminiReady(), false));
  await withEnv({ CLAUDE_PUBLIC_SUMMARIES: "true", ANTHROPIC_API_KEY: "k", GEMINI_ENABLED: "true", GEMINI_API_KEY: "k" }, () => {
    assert.equal(geminiReady(), false);
    assert.equal(teamAiReady(), false); // the two Claude switches are separate
    assert.throws(() => makeGen());
  });
  for (const f of ["ai-answer", "ai-screenshot", "ai-rewrite", "ai-consent", "cron-draft"]) {
    const src = readFileSync(`api/${f}.ts`, "utf8");
    assert.match(src, /geminiReady\(\)/, f);
    assert.doesNotMatch(src, /teamAiReady|claudeReady/, f);
    // Only the short summary and its agreement know about Claude.
    if (!f.startsWith("ai-answer") && f !== "ai-consent") assert.doesNotMatch(src, /claude\.js/, f);
  }
});

test("a visitor's own words are recognized whatever the case and punctuation", () => {
  assert.ok(isVisitorsText("does my acne cream cause cancer", ["Does my acne cream cause cancer?"]));
  assert.ok(!isVisitorsText("Acne creams cause cancer", ["Does my acne cream cause cancer?"]));
});

test("a real call sends only the prompt, and the answer is read by the same code as before", async () => {
  let sent: any, reply: any;
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      sent = JSON.parse(body);
      res.setHeader("content-type", "text/event-stream");
      const { content, stop_reason, usage, ...rest } = reply;
      const events = [
        { type: "message_start", message: { ...rest, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } },
        ...content.flatMap((b: any, index: number) => b.type === "text"
          ? [{ type: "content_block_start", index, content_block: { type: "text", text: "" } },
            // In two pieces, as a real answer arrives.
            { type: "content_block_delta", index, delta: { type: "text_delta", text: b.text.slice(0, 5) } },
            { type: "content_block_delta", index, delta: { type: "text_delta", text: b.text.slice(5) } },
            { type: "content_block_stop", index }]
          : [{ type: "content_block_start", index, content_block: b }, { type: "content_block_stop", index }]),
        { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } },
        { type: "message_stop" },
      ];
      res.end(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as { port: number };
  const message = (stop_reason: string, text: string) => ({
    id: "msg_1", type: "message", role: "assistant", model: "m", stop_reason, stop_sequence: null,
    content: [{ type: "thinking", thinking: "", signature: "s" }, ...(text ? [{ type: "text", text }] : [])],
    usage: { input_tokens: 10, output_tokens: 5 },
  });
  try {
    await withEnv({ ...ON, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}` }, async () => {
      const ask = makeAsk(makeGen());
      reply = message("end_turn", '{"category":"general_health_claim"}');
      const out = await ask("sort", SortSchema, "rules", "claim", 100);
      assert.equal(out.data.category, "general_health_claim");
      assert.deepEqual(out.usage, { input_tokens: 10, output_tokens: 5 });
      assert.deepEqual(Object.keys(sent).sort(), ["max_tokens", "messages", "model", "output_config", "stream", "system"]);
      assert.equal(sent.model, "claude-haiku-5-5");
      reply = message("refusal", "");
      await assert.rejects(ask("sort", SortSchema, "rules", "claim", 100), Refused);
      reply = message("schema_enforcement_failed", '{"cat');
      await assert.rejects(ask("sort", SortSchema, "rules", "claim", 100), /SCHEMA_ENFORCEMENT_FAILED/);
    });
  } finally { server.close(); }
});

test("every object in a schema is closed, as Anthropic requires, and pictures are refused", () => {
  const closed = (n: any): void => {
    if (!n || typeof n !== "object") return;
    if (n.properties) assert.equal(n.additionalProperties, false);
    assert.ok(!("maxItems" in n) && !("maximum" in n));
    Object.values(n).forEach(closed);
  };
  const base = { model: "claude-haiku-5-5", system: "s", prompt: "p", maxTokens: 100 };
  for (const s of [NotesSchema, SummarySchema]) closed((claudeRequest({ ...base, jsonSchema: toGeminiSchema(s) }).output_config as any).format.schema);
  assert.throws(() => claudeRequest({ ...base, image: { mimeType: "image/png", data: "x" } }), /pictures/);
  assert.equal(fromClaude({ content: [], stop_reason: "max_tokens", usage: { input_tokens: 1, output_tokens: 1 } } as any).finishReason, "MAX_TOKENS");
});

test("costs use Claude's prices, and errors name the right service", () => {
  assert.equal(geminiCostUsd("claude-sonnet-5-6", { input: 1_000_000, output: 100_000 }), 3);
  assert.equal(geminiCostUsd("claude-haiku-5-5", { input: 100_000, output: 10_000 }), 0.015);
  assert.equal(geminiCostUsd("claude-haiku-5-5", { input: 200_000, output: 10_000 }), 0.125);
  const err = (status: number, message: string) => Anthropic.APIError.generate(status, { error: { message } }, message, new Headers());
  assert.match(friendlyGeminiError(err(401, "x")), /ANTHROPIC_API_KEY/);
  assert.match(friendlyGeminiError(err(400, "Your credit balance is too low")), /out of credit/);
  assert.equal(friendlyClaudeError(new Error("x")), null);
});

test("a long list of studies is split for the notes, with none lost or read twice", () => {
  const ids = Array.from({ length: 40 }, (_, i) => i);
  assert.deepEqual(batches(ids).map((b) => b.length), [14, 14, 12]);
  assert.deepEqual(batches(ids).flat(), ids);
  assert.deepEqual(batches([1, 2]), [[1, 2]]);
  assert.deepEqual(batches([]), [[]]);
});

test("the accuracy test answers before Vercel cuts it off, and counts what a failed claim cost", () => {
  const src = readFileSync("api/team-tools.ts", "utf8");
  const [, last, answer] = src.match(/LAST_CALL_MS = ([\d_]+), ANSWER_BY_MS = ([\d_]+)/)!.map((x) => Number(x.replaceAll("_", "")));
  assert.ok(last < answer && answer < 300_000);
  assert.match(src, /accuracy test case failed", e\);\s+await record\(\);/);
});
