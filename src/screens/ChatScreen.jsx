// Ask MedCheck: a chat for health claims. One question at a time, and every reply follows the
// same rules as search:
//   1. A claim already in MedCheck is shown only when it's really the same claim (sameClaims in
//      lib/search.js), with its verdict. Free, no AI.
//   2. Otherwise, with AI answers switched on, the AI answer from /api/ai-answer: only PubMed and
//      trusted health sites, a second AI checks every sentence, each source is linked, and the
//      reply is labeled "Summarized by AI". Diagnosis, treatment, medicine and personal-symptom
//      questions get the safe reply and go to the team.
//   3. A checked answer gets a plain verdict (true, false, unclear) worked out from the rating in
//      code, and is added to the claims list when the database allows publishing without a person.
//   4. If the sources don't cover it, the reply says so plainly.
// The chat has no memory between questions on purpose: each question is checked on its own.
import React, { useEffect, useRef, useState } from "react";
import { Bot, Send } from "lucide-react";
import { callApi } from "../lib/api.js";
import { sameClaims, searchTopics } from "../lib/search.js";
import { AnswerBody, ConsentBox, agreeToAi, useAiAnswersOn } from "../AiAnswer.jsx";
import ScreenshotCheck from "../ScreenshotCheck.jsx";
import { COLORS, SANS, ClaimRow, ScreenTitle, Verdict, secondaryButton } from "../ui.jsx";

const STARTERS = ["Does cracking your knuckles cause arthritis?", "Is sugar bad for kids' behavior?", "Do energy drinks dehydrate you?"];
const NOT_COVERED = "The trusted sources didn't give a checked answer for this, so I won't guess.";

let saved = []; // keeps the conversation while switching screens, until the app is closed

export default function ChatScreen({ topics, onOpenTopic, user, onGoToAccount, onClaimsAdded }) {
  const aiOn = useAiAnswersOn();
  const [messages, setMessages] = useState(saved);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef(null);

  useEffect(() => {
    saved = messages;
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages]);

  const add = (m) => setMessages((list) => [...list, { id: `${Date.now()}-${list.length}`, ...m }]);
  const replace = (id, m) => setMessages((list) => list.map((x) => (x.id === id ? { ...x, ...m } : x)));

  const askAi = async (question, id) => {
    try {
      const out = await callApi("ai-answer", { claim: question });
      replace(id, { kind: "ai", out });
      if (out.added_claim_id) onClaimsAdded?.();
    } catch (e) {
      if (e.message === "consent_needed") replace(id, { kind: "consent" });
      else replace(id, { kind: "text", text: e.message });
    }
  };

  const send = async (raw) => {
    const question = String(raw || "").trim().slice(0, 200);
    if (!question || busy) return;
    setText("");
    add({ from: "you", kind: "text", text: question });
    const same = sameClaims(topics, question);
    if (same.length) {
      add({ from: "bot", kind: "reviewed", question, results: same });
      return;
    }
    const { results } = searchTopics(topics, question);
    if (!aiOn) {
      add({ from: "bot", kind: "close", question, results: results.slice(0, 3), text: "We haven't reviewed that claim yet." });
      return;
    }
    if (!user) {
      add({ from: "bot", kind: "signin", question, results: results.slice(0, 3) });
      return;
    }
    const id = `${Date.now()}-ai`;
    setMessages((list) => [...list, { id, from: "bot", kind: "waiting", question }]);
    setBusy(true);
    await askAi(question, id);
    setBusy(false);
  };

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, background: COLORS.bg }}>
      <div style={{ flex: 1, overflowY: "auto", padding: "20px 20px 8px" }}>
        <ScreenTitle title="Ask MedCheck" subtitle="Ask about a health claim. Answers come only from reviewed claims, PubMed and trusted health sites, with links." />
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
                  <BotReply m={m} {...{ topics, onOpenTopic, onGoToAccount }} onAgree={async () => {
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
        {aiOn && <ScreenshotCheck compact user={user} onGoToAccount={onGoToAccount} onPick={send} />}
        <label htmlFor="chat-input" className="sr-only">Your question</label>
        <input
          id="chat-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask about a health claim"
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

function BotReply({ m, topics, onOpenTopic, onGoToAccount, onAgree, onCancel }) {
  const rows = (list) => list.map((t) => <ClaimRow key={t.id} topic={t} onOpen={onOpenTopic} />);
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
  if (m.kind === "close" || m.kind === "signin") {
    return (
      <>
        <p style={{ margin: "0 0 10px" }}>
          {m.kind === "signin" ? "We haven't reviewed that claim yet. Sign in and I'll check PubMed and trusted health sites for you." : m.text}
        </p>
        {m.kind === "signin" && <button style={{ ...secondaryButton, marginBottom: 10 }} onClick={onGoToAccount}>Sign in</button>}
        {m.results.length > 0 && <p style={{ margin: "0 0 8px", color: COLORS.muted }}>The closest claims we've reviewed:</p>}
        {rows(m.results)}
      </>
    );
  }
  if (m.kind === "waiting") {
    return (
      <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
        <Bot size={16} aria-hidden="true" /> Reading PubMed and trusted health sites… this can take a minute.
      </p>
    );
  }
  if (m.kind === "consent") return <ConsentBox onAgree={onAgree} onCancel={onCancel} />;
  if (m.kind === "ai") {
    const out = m.out.status === "sent_to_team" ? { ...m.out, message: `${NOT_COVERED} ${m.out.message}` } : m.out;
    return <AnswerBody out={out} query={m.question} topics={topics} onOpenTopic={onOpenTopic} />;
  }
  return <p style={{ margin: 0 }}>{m.text}</p>;
}
