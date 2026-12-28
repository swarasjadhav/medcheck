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
import { Activity, ArrowUp, BadgeCheck, Bot, CupSoda, Lightbulb, MessageCircleQuestion, RotateCcw, Sparkles } from "lucide-react";
import { provenance } from "../lib/provenance.js";
import { callApi } from "../lib/api.js";
import { answerFor } from "../lib/match.js";
import { sameClaims } from "../lib/search.js";
import { ClosestClaim, EvidenceSummary, StudyFindings } from "../SearchAnswer.jsx";
import { smallTalk, claimProblem } from "../lib/small-talk.js";
import { ASSISTANT_NAME, ASSISTANT_TAGLINE } from "../lib/assistant.js";
import { AnswerBody, ConsentBox, agreeToAi, useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import { Articles, SAFE_SOURCE_LINK } from "../SourceResults.jsx";
import { IncompleteNote } from "../ResearchDetails.jsx";
import { DigestView } from "../ResearchSummary.jsx";
import { COLORS, ClaimRow, ScreenTitle, primaryButton, secondaryButton } from "../ui.jsx";

const STARTERS = [
  { text: "Tell me a health fact", Icon: Lightbulb },
  { text: "Does cracking your knuckles cause arthritis?", Icon: Activity },
  { text: "Is sugar bad for kids' behavior?", Icon: MessageCircleQuestion },
  { text: "Do energy drinks dehydrate you?", Icon: CupSoda },
];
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
        const best = answerFor(topics, question);
        replace(id, {
          kind: "links", links: (out.links || []).filter((l) => SAFE_LINK.test(String(l.url))), incomplete: out.incomplete,
          ...(out.incomplete ? {} : { research: out.research, findings: out.findings }), closest: best?.match === "near" ? best.topic : null,
        });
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
    <div className="chat">
      <div className="page">
        {messages.length === 0 ? (
          <>
            <ScreenTitle title={`Ask ${ASSISTANT_NAME}`} subtitle={`${ASSISTANT_NAME} is ${ASSISTANT_TAGLINE}. Ask about a health claim you've heard.`} />
            <div className="starter-grid">
              {STARTERS.map(({ text: t, Icon }) => (
                <button key={t} type="button" className="card" onClick={() => send(t)}><Icon size={20} strokeWidth={1.9} aria-hidden="true" />{t}</button>
              ))}
            </div>
            <div className="card who" style={{ gridTemplateColumns: "1fr" }}>
              <div><span className="tag team"><BadgeCheck size={16} aria-hidden="true" /> Checked claims first</span><p>If our team has rated it, you get that rating and its sources.</p></div>
              {aiOn
                ? <div><span className="ai-tag"><Bot size={14} aria-hidden="true" /> Then an AI summary</span><p>It's written only from the studies found, with numbered sources, and always labeled.</p></div>
                : <div><span className="tag"><Sparkles size={15} aria-hidden="true" /> Then the research</span><p>If we haven't, {ASSISTANT_NAME} searches PubMed and trusted health sites and gives you the links.</p></div>}
            </div>
          </>
        ) : (
          <div className="section-row" style={{ marginBottom: 14 }}>
            <h1 style={{ margin: 0, fontSize: 18, letterSpacing: -0.35 }}>Ask {ASSISTANT_NAME}</h1>
            <button type="button" className="text-button" disabled={busy} onClick={() => setMessages([])}><RotateCcw size={15} aria-hidden="true" /> New chat</button>
          </div>
        )}
        <ol aria-label="Conversation" aria-live="polite" className="chat-list">
          {messages.map((m) => (
            <li key={m.id} className={m.from === "you" ? "you" : undefined}>
              {m.from === "you" ? (
                <div><span className="sr-only">You asked: </span>{m.text}</div>
              ) : (
                <>
                <span className="sage" aria-hidden="true"><Sparkles size={17} /></span>
                <div className="card reply">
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
                </>
              )}
            </li>
          ))}
        </ol>
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="composer">
        <div className="search-box">
          {aiOn && <ScreenshotCheck compact aiOn user={user} onGoToAccount={onGoToAccount} onPick={send} />}
          <label htmlFor="chat-input" className="sr-only">Your question</label>
          <input id="chat-input" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about a health claim" maxLength={200} autoComplete="off" enterKeyHint="send" style={{ paddingLeft: 8 }} />
          <button type="submit" aria-label="Send" disabled={busy || !text.trim()} style={{ ...primaryButton, width: 46, height: 46, padding: 0, flexShrink: 0, opacity: busy || !text.trim() ? 0.45 : 1 }}>
            <ArrowUp size={20} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
        <p className="fine-print">For learning, not medical advice. {aiOn ? "AI can be wrong, so check the sources." : "Always read the sources."}</p>
      </form>
    </div>
  );
}

function BotReply({ m, topics, user, onOpenTopic, onGoToAccount, onAgree, onCancel, onOffer, onAsk, busy }) {
  const rows = (list) => list.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />);
  const offers = m.offers?.length ? (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
      {m.offers.map((o) => (
        <button key={o.action} disabled={busy} onClick={() => onOffer(o.action)} style={{ ...secondaryButton, minHeight: 44 }}>{o.label}</button>
      ))}
    </div>
  ) : null;
  if (m.kind === "fact") {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>{m.text}</p>
        {rows([m.topic])}
        <p style={{ margin: "0 0 4px" }}>{m.topic.short}</p>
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
        <p style={{ margin: "0 0 12px", color: COLORS.dark, fontWeight: 600 }}>{provenance(m.results[0]).kind === "team" ? "Good news, our team has already checked this one!" : "MedCheck has this one, but it's still under review. An AI summarized it."}</p>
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
      <>
        <p style={{ margin: "0 0 14px" }}>Good question! Searching PubMed, Europe PMC, MedlinePlus and ClinicalTrials.gov…</p>
        <span className="skeleton" style={{ height: 13, width: "85%" }} />
        <span className="skeleton" style={{ height: 13, width: "64%", marginTop: 10 }} />
      </>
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
        {m.out && <div style={{ marginTop: 24 }}><AnswerBody out={m.out} query={m.question} topics={topics} onOpenTopic={onOpenTopic} /></div>}
        {m.error && <p style={{ margin: 0 }}>{m.error}</p>}
      </div>
    );
  }
  return (
    <div>
      <p style={{ margin: "0 0 14px" }}>
        {m.links.length
          ? "MedCheck hasn't reviewed this claim yet, so there's no rating. Here's what trusted health sources have on it:"
          : "MedCheck hasn't reviewed this claim yet, and I didn't find a trusted page on it right away."}
      </p>
      {m.closest && <ClosestClaim topic={m.closest} onOpen={onOpenTopic} />}
      <IncompleteNote text={m.incomplete} />
      <EvidenceSummary research={m.research} />
      <StudyFindings findings={m.findings} />
      {m.links.length > 0 && (
        <>
          <Articles links={m.links} quoted={m.findings} />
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
