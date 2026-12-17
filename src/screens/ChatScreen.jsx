// Ask MedCheck: a chat for health claims. One question at a time, and every reply follows the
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
import { smallTalk, looksLikeClaim, NOT_A_CLAIM_TEXT } from "../lib/small-talk.js";
import { AnswerBody, ConsentBox, agreeToAi, useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import { SAFE_SOURCE_LINK, SourceList } from "../SourceResults.jsx";
import { DigestView } from "../ResearchSummary.jsx";
import { COLORS, SANS, ClaimRow, ScreenTitle, Verdict, secondaryButton } from "../ui.jsx";

const STARTERS = ["Hi!", "Tell me a health fact", "Does cracking your knuckles cause arthritis?", "Is sugar bad for kids' behavior?", "Do energy drinks dehydrate you?"];
const NOT_COVERED = "The trusted sources didn't give a checked answer for this, so I won't guess.";
// The instant links only ever point at MedlinePlus and PubMed.
const SAFE_LINK = SAFE_SOURCE_LINK;
const AI_OFF = "This claim isn't in MedCheck yet. Searching trusted health sites with AI isn't turned on in this version of the app yet, so I can't look it up right now.";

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
        const rate = digest.status === "digest" && digest.direct_count > 0;
        replace(id, { kind: "links", links, digest, pending: rate });
        ready();
        if (!rate) return;
      } else if (digest.status === "links") {
        links = (digest.links || []).filter((l) => SAFE_LINK.test(String(l.url)));
        replace(id, { kind: "links", links, pending: true });
        ready();
      } else if (digest.status !== "advice") {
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
      add({ from: "bot", kind: "text", text: "Sure! Type a health claim you've heard, like \"Does sugar make kids hyperactive?\", and I'll check it." });
      input.current?.focus();
    }
  };

  const check = async (question) => {
    const same = sameClaims(topics, question);
    if (same.length) {
      add({ from: "bot", kind: "reviewed", question, results: same });
      return;
    }
    // "?", one letter or one word isn't a claim: no AI search and no team request.
    if (!looksLikeClaim(question)) {
      add({ from: "bot", kind: "text", text: NOT_A_CLAIM_TEXT });
      return;
    }
    // Not one of MedCheck's claims: the AI searches PubMed and the trusted health sites. Loosely
    // similar claims aren't listed, because they answer a different question.
    if (!aiOn) {
      add({ from: "bot", kind: "text", text: AI_OFF });
      return;
    }
    if (!user) {
      add({ from: "bot", kind: "signin", question });
      return;
    }
    const id = `${Date.now()}-ai`;
    setMessages((list) => [...list, { id, from: "bot", kind: "waiting", question }]);
    setBusy(true);
    // Free the box as soon as the links show, so the person can ask something else meanwhile.
    let freed = false;
    await askAi(question, id, () => { freed = true; setBusy(false); });
    if (!freed) setBusy(false);
  };

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, background: COLORS.bg }}>
      <div style={{ flex: 1, overflowY: "auto", padding: "20px 20px 8px" }}>
        <ScreenTitle title="Ask MedCheck" subtitle="Say hi, or ask about a health claim. Answers come only from reviewed claims, PubMed and trusted health sites, with links." />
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
                <div style={{ maxWidth: "85%", background: COLORS.dark, color: COLORS.bg, borderRadius: "16px 16px 4px 16px", padding: "10px 14px", fontFamily: SANS, fontSize: 15 }}>
                  <span className="sr-only">You asked: </span>{m.text}
                </div>
              ) : (
                <div style={{ width: "100%", background: COLORS.white, border: `1px solid ${COLORS.border}`, borderRadius: "16px 16px 16px 4px", padding: "12px 14px", fontFamily: SANS, fontSize: 14.5, color: COLORS.dark }}>
                  <span className="sr-only">MedCheck: </span>
                  <BotReply m={m} {...{ topics, onOpenTopic, onGoToAccount, busy }} onOffer={onOffer} onAgree={async () => {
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
          placeholder="Say hi or ask about a health claim"
          maxLength={200}
          autoComplete="off"
          enterKeyHint="send"
          style={{ flex: 1, minHeight: 44, border: `1px solid ${COLORS.border}`, borderRadius: 999, padding: "0 16px", fontFamily: SANS, fontSize: 16, color: COLORS.dark, background: COLORS.bg }}
        />
        <button type="submit" aria-label="Send" disabled={busy || !text.trim()} style={{ width: 44, height: 44, borderRadius: 999, border: "none", background: COLORS.teal, color: COLORS.white, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", opacity: busy || !text.trim() ? 0.6 : 1 }}>
          <Send size={18} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}

function BotReply({ m, topics, onOpenTopic, onGoToAccount, onAgree, onCancel, onOffer, busy }) {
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
        <p style={{ margin: "0 0 10px" }}>MedCheck has already checked this claim.</p>
        <Verdict level={m.results[0].verdict} />
        <p style={{ margin: "0 0 10px" }}>{m.results[0].short}</p>
        {rows(m.results)}
        <p style={{ margin: "6px 0 0", fontSize: 13, color: COLORS.muted }}>Tap the claim to see the evidence and sources.</p>
      </>
    );
  }
  if (m.kind === "signin") {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>This claim isn't in MedCheck yet. Sign in and I'll search PubMed and trusted health sites for you.</p>
        <button style={secondaryButton} onClick={onGoToAccount}>Sign in</button>
      </>
    );
  }
  if (m.kind === "waiting") {
    return (
      <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
        <Bot size={16} aria-hidden="true" /> Looking this up on PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov…
      </p>
    );
  }
  if (m.kind === "links") return <QuickLinks m={m} topics={topics} onOpenTopic={onOpenTopic} />;
  if (m.kind === "consent") return <ConsentBox onAgree={onAgree} onCancel={onCancel} />;
  if (m.kind === "ai") {
    const out = m.out.status === "sent_to_team" ? { ...m.out, message: `${NOT_COVERED} ${m.out.message}` } : m.out;
    return <AnswerBody out={out} query={m.question} topics={topics} onOpenTopic={onOpenTopic} />;
  }
  return <p style={{ margin: 0 }}>{m.text}</p>;
}

// The instant answer: no rating and no AI writing, only links to the sources' own pages, clearly
// labeled as not reviewed. The team's checked rating comes later, once a team member approves it.
function QuickLinks({ m, topics, onOpenTopic }) {
  const muted = { fontSize: 13, color: COLORS.muted };
  if (m.digest) {
    return (
      <div>
        {m.digest.status === "digest" ? <DigestView out={m.digest} /> : <p style={{ margin: "0 0 8px" }}>{m.digest.message}</p>}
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
