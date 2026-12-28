import type { NextConfig } from "next";
import { securityHeaders } from "./src/config/security-headers";
const nextConfig: NextConfig = {
  outputFileTracingIncludes: {"/api/markets/stream":["./src/lib/market-data/providers/upstox/proto/*.proto"]},
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  async redirects() { return [{source:"/downloads/Zerion-X1-3.apk",destination:"/downloads/Zerion-X1-5.apk",permanent:false}]; },
  async headers() { return [{source:"/downloads/Zerion-X1-5.apk",headers:[{key:"Content-Type",value:"application/vnd.android.package-archive"},{key:"Content-Disposition",value:"attachment; filename=Zerion-X1-5.apk"}]},{ source: "/(.*)", headers: [...securityHeaders] }]; },
};
export default nextConfig;
