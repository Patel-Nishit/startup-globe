"use client";

import { useState } from "react";
import { STATUS } from "../format";

type Props = { startup: { id: string; name: string; website: string | null } | null };
type Field = { name: string; label: string; hint?: string; type?: string; required?: boolean; long?: boolean; max?: number };

// The backend checks everything again; these only spare a round trip.
const COMPANY: Field[] = [
  { name: "name", label: "Company name", required: true, max: 100 },
  { name: "website", label: "Website", type: "url", required: true, max: 200, hint: "Starting with https://" },
  { name: "city", label: "City", max: 80 },
  { name: "country", label: "Country", max: 80, hint: "In English, like Germany" },
  { name: "about", label: "What it does, in one line", max: 200 },
];
const NEWS: Field[] = [
  { name: "happened", label: "What happened, in one line", max: 150, hint: "For example: Acquired by Walmart" },
  { name: "amount", label: "Amount raised, in US dollars", type: "number", hint: "Leave empty if it wasn’t disclosed" },
  { name: "day", label: "Date of this news", type: "date" },
  { name: "source", label: "Link where we can check this", type: "url", required: true, max: 500, hint: "A news story, filing or the company’s own announcement" },
];
const YOU: Field[] = [
  { name: "email", label: "Your email", type: "email", max: 200, hint: "Only to ask you about this entry. Never shown." },
  { name: "message", label: "Anything else we should know", long: true, max: 1000 },
];

function Input({ f, value }: { f: Field; value?: string }) {
  const id = `f-${f.name}`;
  const props = { id, name: f.name, required: f.required, maxLength: f.max, defaultValue: value, "aria-describedby": f.hint && `${id}-hint` };
  return (
    <div className="field">
      <label htmlFor={id}>
        {f.label}
        {!f.required && <span> (optional)</span>}
      </label>
      {f.long ? (
        <textarea rows={4} {...props} />
      ) : (
        <input type={f.type ?? "text"} min={f.type === "number" ? 1 : undefined} step={f.type === "number" ? "any" : undefined} {...props} />
      )}
      {f.hint && <p id={`${id}-hint`}>{f.hint}</p>}
    </div>
  );
}

export default function SubmitForm({ startup }: Props) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function send(form: HTMLFormElement) {
    setState("sending");
    setError("");
    const body = Object.fromEntries(
      [...new FormData(form)].filter(([, v]) => v !== "").map(([k, v]) => [k, k === "amount" ? Number(v) : v]),
    );
    try {
      const r = await fetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, startup_id: startup?.id }),
      });
      if (r.ok) return setState("sent");
      const { detail } = await r.json().catch(() => ({ detail: null }));
      // FastAPI lists each invalid field; show the first in plain words.
      const first = Array.isArray(detail) ? detail[0] : null;
      const field = first?.loc?.at(-1);
      const label = [...COMPANY, ...NEWS, ...YOU].find((f) => f.name === field)?.label;
      const message = first ? String(first.msg).replace(/^Value error, /, "") : detail;
      setError(label ? `${label}: ${message}` : message || "We couldn’t save this. Try again.");
      if (label) (form.elements.namedItem(field) as HTMLElement | null)?.focus();
    } catch {
      setError("We couldn’t reach the server. Check your connection and try again.");
    }
    setState("idle");
  }

  if (state === "sent")
    return (
      <div className="sent" role="status">
        <h2>Thanks, we’ve got it</h2>
        <p>We’ll check the link you sent. If it holds up, it appears on the site.</p>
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
      <fieldset>
        <legend>The company</legend>
        {COMPANY.map((f) => (
          <Input key={f.name} f={f} value={startup ? { name: startup.name, website: startup.website ?? "" }[f.name] : undefined} />
        ))}
      </fieldset>
      <fieldset>
        <legend>The news</legend>
        <div className="field">
          <label htmlFor="f-status">
            Where is it now?<span> (optional)</span>
          </label>
          <select id="f-status" name="status" defaultValue="">
            <option value="">Not sure, or no change</option>
            {(["operating", "listed", "acquired", "closed"] as const).map((k) => (
              <option key={k} value={k}>
                {k === "operating" ? "Still running, privately owned" : STATUS[k]}
              </option>
            ))}
          </select>
        </div>
        {NEWS.map((f) => (
          <Input key={f.name} f={f} />
        ))}
      </fieldset>
      <fieldset>
        <legend>You</legend>
        {YOU.map((f) => (
          <Input key={f.name} f={f} />
        ))}
      </fieldset>
      <div className="trap" aria-hidden>
        <label htmlFor="f-nickname">Leave this empty</label>
        <input id="f-nickname" name="nickname" tabIndex={-1} autoComplete="off" />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="send" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Send for review"}
      </button>
    </form>
  );
}
