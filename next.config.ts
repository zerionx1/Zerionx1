import type { NextConfig } from "next";
import { securityHeaders } from "./src/config/security-headers";
const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/releases/android": [
      "./public/downloads/Zerion-X1-11.apk",
      "./public/downloads/Zerion-X1-12.apk",
    ],
    "/api/markets/stream": [
      "./src/lib/market-data/providers/upstox/proto/*.proto",
    ],
  },
  output: "standalone",
  images: { formats: ["image/webp"] },
  compress: true,
  reactStrictMode: true,
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: "/downloads/Zerion-X1-latest.apk",
        destination: "/api/releases/android",
        permanent: false,
      },
      {
        source: "/downloads/Zerion-X1-3.apk",
        destination: "/api/releases/android",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/downloads/Zerion-X1-12.apk",
        headers: [
          {
            key: "Content-Type",
            value: "application/vnd.android.package-archive",
          },
          {
            key: "Content-Disposition",
            value: "attachment; filename=Zerion-X1-12.apk",
          },
        ],
      },
      { source: "/(.*)", headers: [...securityHeaders] },
    ];
  },
};
export default nextConfig;
