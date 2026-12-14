// "Draft every idea": a failed idea says why, and Google's limits stop the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { errorReason, ideaErrorResponse } from "../api/_lib/draftjob.js";

const googleError = (code: number, text: string) =>
  Object.assign(new Error(JSON.stringify({ error: { code, message: text, status: code === 429 ? "RESOURCE_EXHAUSTED" : "X" } })), { status: code });

test("Google's daily limit stops the run with a 429 and says when it resets", () => {
  const r = ideaErrorResponse(googleError(429, "Quota exceeded for metric GenerateRequestsPerDayPerProjectPerModel-FreeTier"));
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "daily_limit");
  assert.match(r.body.error, /used up Google's free requests for today/);
  assert.match(r.body.error, /Draft all again/);
});

test("Google's per-minute limit also stops the run", () => {
  const r = ideaErrorResponse(googleError(429, "Quota exceeded for metric GenerateRequestsPerMinute"));
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "rate_limit");
});

test("any other error is a 502 that says what went wrong", () => {
  const r = ideaErrorResponse(new Error("Couldn't read the job's records: permission denied"));
  assert.equal(r.status, 502);
  assert.match(r.body.error, /Couldn't read the job's records/);
  assert.equal(errorReason(googleError(403, "API key not valid")), "Google didn't accept the Gemini API key. Check GEMINI_API_KEY in Vercel.");
});
