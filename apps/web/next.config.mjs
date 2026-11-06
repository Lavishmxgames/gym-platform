import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

// Defense in depth: the private area is never cached, also when the proxy does not run for a path.
// The locales are listed on purpose, so a public path never gets this header
const privateHeaders = [{ key: "Cache-Control", value: "private, no-cache, no-store, max-age=0, must-revalidate" }];

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@gym/shared"],
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/:locale(es|en)/app/:path*", headers: privateHeaders },
    ];
  },
};

export default withNextIntl(nextConfig);
