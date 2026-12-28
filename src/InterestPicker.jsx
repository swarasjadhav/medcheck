// Picking interests: the chips themselves (also in the welcome tour), and the sheet that opens from the
// Feed and Account.
import React, { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { INTERESTS, readInterests, saveInterests } from "./lib/interests.js";
import { primaryButton, secondaryButton } from "./ui.jsx";

export function InterestChips({ picked, onChange }) {
  const toggle = (id) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="interests" role="group" aria-label="Your interests">
      {INTERESTS.map((i) => (
        <button key={i.id} type="button" aria-pressed={picked.includes(i.id)} onClick={() => toggle(i.id)}>
          {picked.includes(i.id) && <Check size={15} strokeWidth={2.6} aria-hidden="true" />}{i.label}
        </button>
      ))}
    </div>
  );
}

export function InterestSheet({ onClose, onSaved }) {
  const [picked, setPicked] = useState(readInterests);
  const dialog = useRef(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const save = () => { saveInterests(picked); onSaved?.(picked); onClose(); };
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby="interests-title" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}>
      <div>
        <h2 id="interests-title">What are you curious about?</h2>
        <p>Your Feed shows these first. Pick none for a bit of everything. This stays on your device.</p>
        <InterestChips picked={picked} onChange={setPicked} />
        <div className="sheet-actions">
          <button type="button" style={primaryButton} onClick={save}>Save</button>
          <button type="button" style={secondaryButton} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </dialog>
  );
}
