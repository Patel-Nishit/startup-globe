import type { Metadata } from "next";
import Review from "./review";

export const metadata: Metadata = {
  title: "Review submissions | Startup Globe",
  robots: { index: false },
};

export default function AdminPage() {
  return (
    <div className="story">
      <article className="narrow">
        <h1>Review submissions and ideas</h1>
        <Review />
      </article>
    </div>
  );
}
