/** AURUM runs inside AROM TRADE at aromx.trade/aurum, so the Supabase session (stored per origin) is shared.
 *  AURUM_EXPORT=1 builds static files for aromx.trade (scripts/build-site.sh); security headers then come from
 *  the root vercel.json. Without it, a Node server build (Docker) is produced. */
const exportSite = process.env.AURUM_EXPORT === "1";
const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];
const nextConfig = {
  basePath: "/aurum",
  output: exportSite ? "export" : "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  ...(exportSite ? {} : { async headers() { return [{ source: "/:path*", headers: security }]; } }),
};
export default nextConfig;
