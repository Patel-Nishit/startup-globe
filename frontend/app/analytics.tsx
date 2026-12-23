"use client";

import Link from "next/link";
import Script from "next/script";
import { useEffect, useState } from "react";

// Set NEXT_PUBLIC_GA_ID (looks like G-XXXXXXXXXX) to turn Google Analytics on. Without it nothing loads.
const ID = process.env.NEXT_PUBLIC_GA_ID;
const KEY = "analytics-consent";

/** Google Analytics, loaded only after the visitor agrees; asks once and remembers the answer in this browser. */
export default function Analytics() {
  const [choice, setChoice] = useState<string | null | undefined>(undefined);
  useEffect(() => setChoice(localStorage.getItem(KEY)), []);
  if (!ID || choice === undefined) return null;

  const decide = (answer: "yes" | "no") => {
    localStorage.setItem(KEY, answer);
    setChoice(answer);
  };

  if (choice === "yes")
    return (
      <>
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${ID}`} strategy="afterInteractive" />
        <Script id="ga" strategy="afterInteractive">
          {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${ID}',{anonymize_ip:true});`}
        </Script>
      </>
    );
  if (choice === "no") return null;
  return (
    <div className="consent" role="dialog" aria-label="Analytics cookies">
      <p>
        May we use Google Analytics cookies to count visits and see which pages help? Nothing else is tracked.{" "}
        <Link href="/sources#privacy">Privacy</Link>
      </p>
      <div>
        <button onClick={() => decide("no")}>No thanks</button>
        <button className="yes" onClick={() => decide("yes")}>
          Accept
        </button>
      </div>
    </div>
  );
}

/** Lets a visitor change their answer: forgets it and reloads, so the question comes back. */
export function ChangeConsent() {
  if (!ID) return null;
  return (
    <button className="link" onClick={() => (localStorage.removeItem(KEY), location.reload())}>
      Change your analytics choice
    </button>
  );
}
