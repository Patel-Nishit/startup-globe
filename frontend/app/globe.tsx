"use client";

import { useEffect, useRef, useState } from "react";
import { createGlobe } from "./engine";
import type { City } from "./types";

type Props = {
  cities: Record<string, City>;
  values: Map<string, number>;
  most: number;
  show: (value: number) => string;
  focus: string | null;
  onPick: (city: string | null) => void;
};

const MAX_LABELS = 4;

/** The top cities by value. The engine hides any label that overlaps a bigger one on screen, so Paris shows when it fits beside London. */
function landmarks(values: Map<string, number>, cities: Record<string, City>) {
  const named: string[] = [];
  for (const [id] of [...values].sort((a, b) => b[1] - a[1])) {
    const c = cities[id];
    // Only near-twins (one metro area) are skipped up front.
    if (
      named.every(
        (n) =>
          Math.hypot(cities[n].lat - c.lat, (cities[n].lng - c.lng) * 0.7) >
          1.5,
      )
    )
      named.push(id);
    // A phone's small globe has room for two names.
    if (
      named.length ===
      (matchMedia("(max-width: 800px)").matches ? 2 : MAX_LABELS)
    )
      break;
  }
  return named;
}

export default function Globe({
  cities,
  values,
  most,
  show,
  focus,
  onPick,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const globe = useRef<ReturnType<typeof createGlobe>>(null);
  const pick = useRef(onPick);
  const [hovered, setHovered] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    pick.current = onPick;
  });
  useEffect(() => {
    try {
      globe.current = createGlobe({
        canvasBox: box.current!,
        labels: labels.current!,
        cities,
        onHover: setHovered,
        onPick: (city) => pick.current(city),
      });
    } catch (e) {
      console.error(e);
      setFailed(true);
    }
    return () => {
      globe.current?.destroy();
      globe.current = null;
    };
  }, [cities]);
  useEffect(
    () => globe.current?.setValues(values, most),
    [cities, values, most],
  );
  const hadFocus = useRef(false);
  useEffect(() => {
    globe.current?.focus(focus);
    if (!focus && hadFocus.current) globe.current?.home();
    hadFocus.current = !!focus;
  }, [cities, focus]);

  // First in the list wins when two names would overlap. With a city chosen, only it is named.
  const named = new Set([hovered, focus].filter((id) => id !== null));
  if (!focus) landmarks(values, cities).forEach((id) => named.add(id));

  return (
    <>
      <div className="canvas" ref={box} aria-hidden />
      {failed && (
        <p className="no-webgl">
          This browser can’t draw the 3D globe. The lists still work.
        </p>
      )}
      <div className="labels" ref={labels} aria-hidden>
        {[...named].map((id) => (
          <div
            key={id}
            data-city={id}
            data-strong={id === hovered || id === focus || undefined}
          >
            {cities[id].name} <b>{show(values.get(id) ?? 0)}</b>
          </div>
        ))}
      </div>
    </>
  );
}
