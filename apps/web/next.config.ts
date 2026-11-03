import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@gym/shared"],
  poweredByHeader: false,
};

export default nextConfig;
