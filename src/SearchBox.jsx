// The search box on the Feed and Fact Check: type a claim, then the arrow or Enter.
import React, { useRef } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { MAX_SEARCH } from "./lib/search-input.js";
import { COLORS, primaryButton } from "./ui.jsx";

export default function SearchBox({ id, value, onChange, onSubmit, placeholder = "Type a health claim" }) {
  const input = useRef(null);
  return (
    <form role="search" onSubmit={(e) => { e.preventDefault(); onSubmit(); input.current?.blur(); }}>
      <label htmlFor={id} className="sr-only">Search health claims</label>
      <div className="search-box">
        <Search size={19} color={COLORS.muted} aria-hidden="true" style={{ flexShrink: 0 }} />
        <input id={id} ref={input} type="search" value={value} maxLength={MAX_SEARCH} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="off" enterKeyHint="search" />
        {value.trim() && (
          <button type="button" className="icon-button" aria-label="Clear search" onClick={() => { onChange(""); input.current?.focus(); }}><X size={18} aria-hidden="true" /></button>
        )}
        <button type="submit" aria-label="Check this claim" style={{ ...primaryButton, width: 46, height: 46, padding: 0, flexShrink: 0 }}>
          <ArrowRight size={20} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}
