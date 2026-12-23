"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The startup's site icon, served by our backend. With a name given, a startup without one shows its
 * initial instead, so names in a list stay lined up; without a name it is simply left out.
 */
export default function Logo({ id, size = 28, name, has = true }: { id: string; size?: number; name?: string; has?: boolean }) {
  const [missing, setMissing] = useState(!has);
  const img = useRef<HTMLImageElement>(null);
  // An image that failed before the page came alive never reports it, so check once on mount.
  useEffect(() => {
    if (img.current?.complete && img.current.naturalWidth === 0) setMissing(true);
  }, []);
  if (missing)
    return name ? (
      <span className="logo initial" style={{ width: size, height: size, fontSize: size * 0.5 }} aria-hidden>
        {name.trim().charAt(0).toUpperCase()}
      </span>
    ) : null;
  return (
    // A tiny icon from our own API: next/image would add nothing here.
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={img} className="logo" src={`/api/logos/${encodeURIComponent(id)}`} alt="" width={size} height={size}
      loading="lazy" decoding="async" onError={() => setMissing(true)} />
  );
}
