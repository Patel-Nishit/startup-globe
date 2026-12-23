import type { MetadataRoute } from "next";
import { SITE } from "./backend";
import { FILES } from "./sitemap";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/"] },
    sitemap: Array.from({ length: FILES }, (_, id) => `${SITE}/sitemap/${id}.xml`),
  };
}
