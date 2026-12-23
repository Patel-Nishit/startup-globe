"use client";

import { useState } from "react";

export default function IdeaForm() {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function send(form: HTMLFormElement) {
    setState("sending");
    setError("");
    try {
      const r = await fetch("/api/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      if (r.ok) return setState("sent");
      const { detail } = await r.json().catch(() => ({ detail: null }));
      const first = Array.isArray(detail) ? detail[0] : null;
      setError(
        first
          ? `${first.loc?.at(-1) === "email" ? "Your email" : "Your idea"}: ${String(first.msg).replace(/^Value error, /, "")}`
          : detail || "We couldn’t save this. Try again.",
      );
    } catch {
      setError(
        "We couldn’t reach the server. Check your connection and try again.",
      );
    }
    setState("idle");
  }

  if (state === "sent")
    return (
      <div className="sent" role="status">
        <h2>Thanks, we’ve got it</h2>
        <p>Ideas shape what we build next.</p>
        <button className="more" onClick={() => setState("idle")}>
          Send another
        </button>
      </div>
    );

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        send(e.currentTarget);
      }}
    >
      <div className="field">
        <label htmlFor="f-text">Your idea</label>
        <textarea
          id="f-text"
          name="text"
          rows={6}
          required
          minLength={3}
          maxLength={2000}
        />
      </div>
      <div className="field">
        <label htmlFor="f-email">
          Your email<span> (optional)</span>
        </label>
        <input
          id="f-email"
          name="email"
          type="email"
          maxLength={200}
          aria-describedby="f-email-hint"
        />
        <p id="f-email-hint">Only to ask you about your idea. Never shown.</p>
      </div>
      <div className="trap" aria-hidden>
        <label htmlFor="f-nickname">Leave this empty</label>
        <input
          id="f-nickname"
          name="nickname"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="send" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Send idea"}
      </button>
    </form>
  );
}
