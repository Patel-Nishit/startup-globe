import { getStartup } from "../../backend";
import { card } from "../../card";
import { dollars } from "../../format";

export { size } from "../../card";
export const contentType = "image/png";
export const alt = "Where this startup is now";

const NOW: Record<string, string> = {
  listed: "Now listed on the stock market",
  acquired: "Acquired",
  closed: "Closed",
  operating: "Still a private company",
  unknown: "Where are they now?",
};

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const s = await getStartup(decodeURIComponent((await params).id));
  const raised = s.rounds.reduce((sum, r) => sum + (r[2] ?? 0), 0);
  return card(s.name, NOW[s.status] ?? NOW.unknown, [
    raised > 0 ? `Raised ${dollars(raised)}` : "", s.location.split(",")[0], s.industry !== "Other" ? s.industry : "",
  ].filter(Boolean));
}
