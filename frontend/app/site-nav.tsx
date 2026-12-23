"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PAGES: [href: string, label: string][] = [
  ["/guide", "How funding works"],
  ["/about", "About"],
  ["/sources", "Sources"],
];

/** Links to the site's pages, the same in every top bar. The current page is marked. */
export default function SiteNav() {
  const here = usePathname();
  return (
    <div className="site-nav">
      {PAGES.map(([href, label]) => (
        <Link key={href} href={href} aria-current={here === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
      <Link href="/submit" aria-current={here === "/submit" ? "page" : undefined}>
        Add a startup
      </Link>
    </div>
  );
}
