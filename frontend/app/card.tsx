import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };

/** The picture shown when a page is shared: a big title, one line under it, and small facts. */
export function card(title: string, line: string, facts: string[]) {
  return new ImageResponse(
    (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%",
        height: "100%", padding: "72px 80px", background: "#fbfdfc", color: "#0f211b", borderTop: "14px solid #0b7a59" }}>
        <div style={{ display: "flex", fontSize: 30, color: "#4d6059" }}>Startup Globe</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ display: "flex", fontSize: title.length > 24 ? 72 : 96, fontWeight: 700, letterSpacing: -3, lineHeight: 1 }}>
            {title}
          </div>
          <div style={{ display: "flex", fontSize: 38, color: "#083b2c" }}>{line}</div>
        </div>
        <div style={{ display: "flex", gap: 40, fontSize: 28, color: "#4d6059" }}>
          {facts.map((fact) => (
            <div key={fact} style={{ display: "flex" }}>{fact}</div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
