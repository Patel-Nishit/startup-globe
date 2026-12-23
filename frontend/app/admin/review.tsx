"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { STATUS, dollars, when } from "../format";
import type { Status } from "../types";

type Entry = {
  id: number;
  created: number;
  startup_id: string | null;
  name: string;
  website: string;
  city: string;
  country: string;
  about: string;
  status: Status | "";
  happened: string;
  amount: number | null;
  day: string | null;
  source: string;
  email: string;
  message: string;
};

export default function Review() {
  const [token, setToken] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");

  async function call(path: string, method = "GET") {
    const r = await fetch(`/api/admin/submissions${path}`, { method, headers: { Authorization: `Bearer ${token}` } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.detail ?? `The server answered ${r.status}.`);
    return body;
  }
  async function refresh() {
    try {
      setEntries(await call(""));
      setError("");
      sessionStorage.setItem("admin", token!);
    } catch (e) {
      setEntries(null);
      setError((e as Error).message);
    }
  }
  async function decide(id: number, decision: "approve" | "reject") {
    try {
      await call(`/${id}/${decision}`, "POST");
      setEntries((list) => list!.filter((e) => e.id !== id));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => setToken(sessionStorage.getItem("admin") ?? ""), []);
  useEffect(() => {
    if (token) refresh();
    // Only on first load: later the form asks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token === null]);

  if (token === null) return null;
  if (!entries)
    return (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          refresh();
        }}
      >
        <div className="field">
          <label htmlFor="token">Password</label>
          <input id="token" type="password" value={token} onChange={(e) => setToken(e.target.value)} required />
          <p>The ADMIN_TOKEN the backend was started with.</p>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="send">Open</button>
      </form>
    );

  return (
    <div className="review">
      <p className="lead">
        {entries.length === 0 ? "Nothing is waiting." : `${entries.length} waiting. Open the link before approving.`}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {entries.map((e) => (
        <section key={e.id}>
          <h2>
            {e.startup_id ? (
              <>
                Correction to <Link href={`/startup/${encodeURIComponent(e.startup_id)}`}>{e.name}</Link>
              </>
            ) : (
              `New: ${e.name}`
            )}
          </h2>
          <dl>
            {(
              [
                ["Sent", new Date(e.created * 1000).toLocaleString("en")],
                ["Website", e.website],
                ["Place", [e.city, e.country].filter(Boolean).join(", ")],
                ["About", e.about],
                ["Now", e.status && STATUS[e.status]],
                ["News", e.happened],
                ["Amount", e.amount && dollars(e.amount)],
                ["Date", e.day && when(e.day)],
                ["Email", e.email],
                ["Note", e.message],
              ] as [string, string | null | 0][]
            ).map(
              ([k, v]) =>
                v && (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ),
            )}
            <div>
              <dt>Check</dt>
              <dd>
                <a href={e.source} target="_blank" rel="noreferrer noopener">
                  {e.source}
                </a>
              </dd>
            </div>
          </dl>
          <div className="actions">
            <button onClick={() => decide(e.id, "approve")}>Approve</button>
            <button onClick={() => decide(e.id, "reject")}>Reject</button>
          </div>
        </section>
      ))}
    </div>
  );
}
