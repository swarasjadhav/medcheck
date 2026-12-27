// Ask Sage (the name lives in lib/assistant.js): a chat for health claims. One question at a time, and every reply follows the
// same rules as search:
//   1. A claim already in MedCheck is shown only when it's really the same claim (sameClaims in
//      lib/search.js), with its verdict. Free, no AI.
//   2. Otherwise, with AI answers switched on, /api/ai-answer: the AI drafts a rating from PubMed
//      and trusted health sites and a second AI checks it. No AI rating is shown in the chat: the
//      reply says the draft is waiting for the team, and it appears in the claims list only after a
//      team member approves it. Diagnosis, treatment, medicine and personal-symptom questions get
//      the safe reply and go to the team.
//   3. If the sources don't cover it, the reply says so plainly.
// Small talk (hi, thanks, "what can you do", "tell me a fact") is answered in the app by
// lib/small-talk.js with fixed replies and no AI call, so it never uses the daily AI limit and
// never gives a rating or advice. A fact is always a claim the team already approved.
// The chat has no memory between questions on purpose: each question is checked on its own.
import React, { useEffect, useRef, useState } from "react";
import { Bot, Send } from "lucide-react";
import { callApi } from "../lib/api.js";
import { sameClaims } from "../lib/search.js";
import { smallTalk, claimProblem } from "../lib/small-talk.js";
import { ASSISTANT_NAME, ASSISTANT_TAGLINE } from "../lib/assistant.js";
import { AnswerBody, ConsentBox, agreeToAi, useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import { SAFE_SOURCE_LINK, SourceList } from "../SourceResults.jsx";
import { DigestView } from "../ResearchSummary.jsx";
import { COLORS, CREAM, SANS, ClaimRow, ScreenTitle, Verdict, secondaryButton } from "../ui.jsx";

const STARTERS = ["Hi!", "Tell me a health fact", "Does cracking your knuckles cause arthritis?", "Is sugar bad for kids' behavior?", "Do energy drinks dehydrate you?"];
const NOT_COVERED = "The trusted sources didn't give me a checked answer for this one, and I'd rather be honest than guess.";
// The instant links only ever point at MedlinePlus and PubMed.
const SAFE_LINK = SAFE_SOURCE_LINK;

const ABOUT_YOU = "This sounds like a question about your own health, so I don't search for it. Please ask a doctor or pharmacist.";

let saved = []; // keeps the conversation while switching screens, until the app is closed

export default function ChatScreen({ topics, onOpenTopic, user, onGoToAccount, onClaimsAdded }) {
  const aiOn = useAiAnswersOn();
  const [messages, setMessages] = useState(saved);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    saved = messages;
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages]);

  const add = (m) => setMessages((list) => [...list, { id: `${Date.now()}-${list.length}`, ...m }]);
  const replace = (id, m) => setMessages((list) => list.map((x) => (x.id === id ? { ...x, ...m } : x)));

  // First the instant answer: links to what MedlinePlus and PubMed have on the claim, with no AI and
  // no rating, in a few seconds. Then the full AI draft runs in the background and goes to the team;
  // the person can keep chatting meanwhile. `ready` is called as soon as they have something to read.
  const askAi = async (question, id, ready = () => {}) => {
    let links = null;
    try {
      // Every source code found, each summarized by the AI, plus an overall summary (one quick AI call).
      const digest = await callApi("ai-answer", { claim: question, digest: true });
      if (digest.status === "digest" || digest.status === "not_enough") {
        links = [];
        // No study tests the claim itself: there's nothing to rate, so the slow rating isn't started.
        const rate = digest.status === "digest" && digest.direct_count > 0 && !digest.incomplete;
        replace(id, { kind: "links", links, digest, pending: rate });
        ready();
        if (!rate) return;
      } else if (digest.status === "links") {
        links = (digest.links || []).filter((l) => SAFE_LINK.test(String(l.url)));
        replace(id, { kind: "links", links, pending: true });
        ready();
      } else if (digest.status === "not_a_claim") {
        replace(id, { kind: "text", text: digest.message });
        return;
      } else if (digest.status !== "advice") {
        // A dose or emergency message, or a search that didn't finish.
        replace(id, { kind: "ai", out: digest });
        return;
      }
    } catch (e) {
      if (e.message === "consent_needed") {
        replace(id, { kind: "consent" });
        return;
      }
    }
    if (links === null) try {
      const quick = await callApi("ai-answer", { claim: question, quick: true });
      if (quick.status === "links") {
        links = (quick.links || []).filter((l) => SAFE_LINK.test(String(l.url)));
        replace(id, { kind: "links", links, pending: true });
        ready();
      } else if (quick.status !== "advice") {
        // A dose, emergency or not-a-claim message: nothing more to do.
        replace(id, { kind: "ai", out: quick });
        return;
      }
    } catch (e) {
      if (e.message === "consent_needed") {
        replace(id, { kind: "consent" });
        return;
      }
      // Anything else: go on to the full search.
    }
    try {
      const out = await callApi("ai-answer", { claim: question });
      if (out.status === "added") onClaimsAdded?.();
      replace(id, links ? { kind: "links", links, pending: false, out } : { kind: "ai", out });
    } catch (e) {
      if (e.message === "consent_needed") replace(id, { kind: "consent" });
      else replace(id, links ? { kind: "links", links, pending: false, error: e.message } : { kind: "text", text: e.message });
    }
  };

  const send = async (raw) => {
    const question = String(raw || "").trim().slice(0, 200);
    if (!question || busy) return;
    setText("");
    add({ from: "you", kind: "text", text: question });
    const last = [...messages].reverse().find((m) => m.from === "bot");
    const talk = smallTalk(question, {
      topics,
      seen: messages.filter((m) => m.kind === "fact").map((m) => m.topic.id),
      lastOffered: Boolean(last?.offers?.some((o) => o.action === "fact")),
    });
    if (talk && talk.kind !== "greet_then") {
      add({ from: "bot", ...talk });
      return;
    }
    if (talk) add({ from: "bot", kind: "text", text: talk.text });
    await check(talk ? talk.rest : question);
  };

  const onOffer = (action) => {
    if (action === "fact") send("Tell me a health fact");
    else {
      add({ from: "bot", kind: "text", text: "Yay, let's do it! Type a health claim you've heard, like \"Does sugar make kids hyperactive?\", and I'll dig into the research." });
      input.current?.focus();
    }
  };

  const check = async (question) => {
    const same = sameClaims(topics, question);
    if (same.length) {
      add({ from: "bot", kind: "reviewed", question, results: same });
      return;
    }
    // "?", one word, a keyboard mash or just a topic ("what is sugar") isn't a claim: a friendly
    // nudge with an example built from their words, and no AI search or team request.
    const problem = claimProblem(question);
    if (problem) {
      add({ from: "bot", kind: "text", text: problem.message });
      return;
    }
    // Not one of MedCheck's claims: our code searches PubMed and the trusted health sites, and the
    // AI only reads and summarizes what code found. Loosely
    // similar claims aren't listed, because they answer a different question.
    if (!aiOn) {
      await showSources(question);
      return;
    }
    if (!user) {
      add({ from: "bot", kind: "signin", question });
      return;
    }
    const id = `${Date.now()}-ai`;
    setMessages((list) => [...list, { id, from: "bot", kind: "waiting", question }]);
    await research(question, id);
  };

  // AI answers are off: our code still searches the databases and shows the sources, with no AI, no
  // rating and no sign-in.
  const showSources = async (question) => {
    const id = `${Date.now()}-sources`;
    setMessages((list) => [...list, { id, from: "bot", kind: "waiting", question }]);
    setBusy(true);
    try {
      const out = await callApi("check-sources", { claim: question });
      if (out.status === "links") {
        replace(id, { kind: "links", links: (out.links || []).filter((l) => SAFE_LINK.test(String(l.url))) });
      } else {
        replace(id, { kind: "text", text: out.message || ABOUT_YOU });
      }
    } catch (e) {
      replace(id, { kind: "text", text: e.message });
    }
    setBusy(false);
  };

  // Fills in the reply `id` with the research on the question.
  const research = async (question, id) => {
    setBusy(true);
    // Free the box as soon as the links show, so the person can ask something else meanwhile.
    let freed = false;
    await askAi(question, id, () => { freed = true; setBusy(false); });
    if (!freed) setBusy(false);
  };

  // Signed in since a "Sign in and I'll find the research" reply: keep that promise for the newest
  // one, without the person typing it again. Older ones get a button, so signing in never spends
  // more than one of the day's AI answers. The first time, the AI agreement still comes first.
  useEffect(() => {
    if (!user || !aiOn || busy) return;
    const waiting = messages.filter((m) => m.kind === "signin" && !m.askAgain);
    if (!waiting.length) return;
    const newest = waiting[waiting.length - 1];
    setMessages((list) => list.map((m) => (m.kind !== "signin" ? m
      : m.id === newest.id ? { ...m, kind: "waiting" } : { ...m, askAgain: true })));
    research(newest.question, newest.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, aiOn, busy, messages]);

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, background: COLORS.bg }}>
      <div style={{ flex: 1, overflowY: "auto", padding: "20px 20px 8px" }}>
        <ScreenTitle title={`Ask ${ASSISTANT_NAME}`} subtitle={`${ASSISTANT_NAME} is ${ASSISTANT_TAGLINE}. Say hi, or ask about a health claim you've heard. Answers come only from reviewed claims, research databases and trusted health sites, always with links.`} />
        {messages.length === 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
            {STARTERS.map((s) => (
              <button key={s} onClick={() => send(s)} style={{ ...secondaryButton, textAlign: "left", minHeight: 44 }}>{s}</button>
            ))}
          </div>
        )}
        <ol aria-label="Conversation" aria-live="polite" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {messages.map((m) => (
            <li key={m.id} style={{ display: "flex", justifyContent: m.from === "you" ? "flex-end" : "flex-start", marginBottom: 12 }}>
              {m.from === "you" ? (
                <div style={{ maxWidth: "85%", background: COLORS.bubble, color: CREAM, borderRadius: "16px 16px 4px 16px", padding: "10px 14px", fontFamily: SANS, fontSize: 15 }}>
                  <span className="sr-only">You asked: </span>{m.text}
                </div>
              ) : (
                <div style={{ width: "100%", background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: "16px 16px 16px 4px", padding: "12px 14px", fontFamily: SANS, fontSize: 14.5, color: COLORS.dark }}>
                  <span className="sr-only">{ASSISTANT_NAME}: </span>
                  <BotReply m={m} {...{ topics, user, onOpenTopic, onGoToAccount, busy }} onOffer={onOffer} onAsk={send} onAgree={async () => {
                    try {
                      await agreeToAi();
                      replace(m.id, { kind: "waiting" });
                      await askAi(m.question, m.id);
                    } catch (e) {
                      replace(m.id, { kind: "text", text: e.message });
                    }
                  }} onCancel={() => replace(m.id, { kind: "text", text: "OK, nothing was sent to the AI." })} />
                </div>
              )}
            </li>
          ))}
        </ol>
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => { e.preventDefault(); send(text); }}
        style={{ borderTop: `1px solid ${COLORS.border}`, background: COLORS.white, padding: "10px 12px", display: "flex", gap: 8, alignItems: "flex-end" }}
      >
        <ScreenshotCheck compact aiOn={aiOn} user={user} onGoToAccount={onGoToAccount} onPick={send} />
        <label htmlFor="chat-input" className="sr-only">Your question</label>
        <input
          id="chat-input"
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Say hi to ${ASSISTANT_NAME} or ask about a health claim`}
          maxLength={200}
          autoComplete="off"
          enterKeyHint="send"
          style={{ flex: 1, minWidth: 0, minHeight: 44, border: `1px solid ${COLORS.border}`, borderRadius: 999, padding: "0 16px", fontFamily: SANS, fontSize: 16, color: COLORS.dark, background: COLORS.bg }}
        />
        <button type="submit" aria-label="Send" disabled={busy || !text.trim()} style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 999, border: "none", background: COLORS.teal, color: COLORS.white, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", opacity: busy || !text.trim() ? 0.6 : 1 }}>
          <Send size={18} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}

function BotReply({ m, topics, user, onOpenTopic, onGoToAccount, onAgree, onCancel, onOffer, onAsk, busy }) {
  const rows = (list) => list.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />);
  const offers = m.offers?.length ? (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
      {m.offers.map((o) => (
        <button key={o.action} disabled={busy} onClick={() => onOffer(o.action)} style={{ ...secondaryButton, minHeight: 40 }}>{o.label}</button>
      ))}
    </div>
  ) : null;
  if (m.kind === "fact") {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>{m.text}</p>
        <p style={{ margin: "0 0 8px", fontWeight: 600 }}>{m.topic.claim}</p>
        <Verdict level={m.topic.verdict} />
        <p style={{ margin: "0 0 10px" }}>{m.topic.short}</p>
        {rows([m.topic])}
        {offers}
      </>
    );
  }
  if (m.kind === "chat" || m.kind === "crisis") {
    return (
      <>
        <p style={{ margin: 0 }}>{m.text}</p>
        {offers}
      </>
    );
  }
  if (m.kind === "reviewed") {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>Good news, our team has already checked this one!</p>
        <Verdict level={m.results[0].verdict} />
        <p style={{ margin: "0 0 10px" }}>{m.results[0].short}</p>
        {rows(m.results)}
        <p style={{ margin: "6px 0 0", fontSize: 13, color: COLORS.muted }}>Tap the claim to see the evidence and sources.</p>
      </>
    );
  }
  if (m.kind === "signin" && user) {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>You're signed in now, so I can look this one up.</p>
        <button style={secondaryButton} disabled={busy} onClick={() => onAsk(m.question)}>Find the research</button>
      </>
    );
  }
  if (m.kind === "signin") {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>Ooh, MedCheck hasn't checked this one yet. Sign in and I'll find the research and explain it for you.</p>
        <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
      </>
    );
  }
  if (m.kind === "waiting") {
    return (
      <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
        <Bot size={16} aria-hidden="true" /> Good question! Searching PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov…
      </p>
    );
  }
  if (m.kind === "links") return <QuickLinks m={m} topics={topics} onOpenTopic={onOpenTopic} onAsk={busy ? null : onAsk} />;
  if (m.kind === "consent") return <ConsentBox onAgree={onAgree} onCancel={onCancel} />;
  if (m.kind === "ai") {
    const out = m.out.status === "sent_to_team" ? { ...m.out, message: `${NOT_COVERED} ${m.out.message}` } : m.out;
    return <AnswerBody out={out} query={m.question} topics={topics} onOpenTopic={onOpenTopic} />;
  }
  return <p style={{ margin: 0 }}>{m.text}</p>;
}

// The instant answer: no rating and no AI writing, only links to the sources' own pages, clearly
// labeled as not reviewed. The team's checked rating comes later, once a team member approves it.
function QuickLinks({ m, topics, onOpenTopic, onAsk }) {
  const muted = { fontSize: 13, color: COLORS.muted };
  if (m.digest) {
    return (
      <div>
        {m.digest.status === "digest" ? <DigestView out={m.digest} onAsk={onAsk} claim={m.question} folds={!m.out?.answer} /> : <p style={{ margin: "0 0 8px" }}>{m.digest.message}</p>}
        {m.pending && (
          <p style={{ margin: "8px 0 0", display: "flex", alignItems: "center", gap: 8, ...muted }}>
            <Bot size={16} aria-hidden="true" /> I'm also working out a checked rating. That takes a few minutes, and you can keep chatting.
          </p>
        )}
        {m.out && <AnswerBody out={m.out} query={m.question} topics={topics} onOpenTopic={onOpenTopic} />}
        {m.error && <p style={{ margin: 0 }}>{m.error}</p>}
      </div>
    );
  }
  return (
    <div>
      <p style={{ margin: "0 0 8px" }}>
        {m.links.length
          ? "MedCheck hasn't reviewed this claim yet, so there's no rating. Here's what trusted health sources have on it:"
          : "MedCheck hasn't reviewed this claim yet, and I didn't find a trusted page on it right away."}
      </p>
      {m.links.length > 0 && (
        <>
          <SourceList links={m.links} />
          <p style={{ ...muted, margin: "0 0 8px" }}>
            Found by searching these databases directly, not by AI. These are the sources' own pages, not MedCheck's answer, and a study's title isn't a rating. Courtesy of the U.S. National Library of Medicine; search results from Europe PMC.
          </p>
        </>
      )}
      {m.pending && (
        <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, ...muted }}>
          <Bot size={16} aria-hidden="true" /> The AI is now reading these studies to summarize them and give a rating. That takes a few minutes, and you can keep chatting.
        </p>
      )}
      {m.out && <AnswerBody out={m.out} query={m.question} topics={topics} onOpenTopic={onOpenTopic} />}
      {m.error && <p style={{ margin: 0 }}>{m.error}</p>}
    </div>
  );
}
