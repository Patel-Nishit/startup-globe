import Link from "next/link";

export default function NotFound() {
  return (
    <div className="story">
      <article>
        <h1>No such startup</h1>
        <p className="lead">This address doesn’t match a startup we have.</p>
        <Link href="/">Search on the globe</Link>
      </article>
    </div>
  );
}
