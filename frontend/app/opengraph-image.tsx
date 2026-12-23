import { card } from "./card";

export { size } from "./card";
export const contentType = "image/png";
export const alt = "Startup Globe: the world's funded startups on a globe";

export default function Image() {
  return card("Startup Globe", "Where the world's funded startups are, and where they are now.", [
    "Funding rounds", "Exits", "Investors",
  ]);
}
