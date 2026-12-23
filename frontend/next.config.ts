import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false, // its badge covers the play button
  rewrites: async () => [
    {
      source: "/api/:path*",
      destination: `${process.env.BACKEND_URL ?? "http://127.0.0.1:8000"}/api/:path*`,
    },
  ],
};

export default nextConfig;
