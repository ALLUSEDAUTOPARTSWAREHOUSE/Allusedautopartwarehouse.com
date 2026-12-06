import type { NextConfig } from "next";
import { withEve } from "eve/next";
import { PRIVATE_PAGE_PREFIXES, PRIVATE_ROBOTS_HEADER } from "./lib/indexing-policy";

// auapw.com is the only public address. Every other storefront hostname
// forwards each page permanently to the same path on auapw.com, so old
// links and search results keep working. Email on the old domain is
// unaffected because it does not go through the website.
const CANONICAL_ORIGIN = "https://auapw.com";
const RETIRED_HOSTS = [
  "allusedautopartswarehouse.com",
  "www.allusedautopartswarehouse.com",
  "www.auapw.com",
  "allautoparts.xyz",
  "www.allautoparts.xyz",
];

const nextConfig: NextConfig = {
  images: {
    // The image optimizer endpoint (/_next/image) is unavailable in this
    // environment and returns 404, which breaks every <Image>. Serving the
    // original files directly makes images render reliably on all devices.
    unoptimized: true,
  },
  async headers() {
    return [
      ...PRIVATE_PAGE_PREFIXES.map((path) => ({
        source: `${path}/:path*`,
        headers: [{ key: "X-Robots-Tag", value: PRIVATE_ROBOTS_HEADER }],
      })),
      {
        source: "/:path*",
        has: [{ type: "host" as const, value: "admin.allusedautopartswarehouse.com" }],
        headers: [{ key: "X-Robots-Tag", value: PRIVATE_ROBOTS_HEADER }],
      },
    ];
  },
  async redirects() {
    // These pages showed sample products with made-up prices and were
    // removed; old links and search results go to the real catalog.
    return [
      ...RETIRED_HOSTS.map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: `${CANONICAL_ORIGIN}/:path*`,
        permanent: true,
      })),
      // Keep the storefront homepage unchanged; the admin hostname uses the
      // existing session-aware entry point and the same protected login.
      {
        source: "/",
        has: [{ type: "host", value: "admin.allusedautopartswarehouse.com" }],
        destination: "/admin",
        permanent: false,
      },
      // Unused admin demos (CMS content never shown on the site, a seller
      // marketplace this store doesn't run) were removed.
      { source: "/admin/cms/:path*", destination: "/admin/dashboard", permanent: false },
      { source: "/admin/marketplace/:path*", destination: "/admin/dashboard", permanent: false },
      { source: "/shop", destination: "/brands", permanent: true },
      { source: "/catalog", destination: "/brands", permanent: true },
      { source: "/comparison", destination: "/brands", permanent: true },

    ];
  },
};

export default withEve(nextConfig);
