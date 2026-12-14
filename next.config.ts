import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // CSP com nonce exige renderização dinâmica: Cache Components/PPR ficam desligados.
  cacheComponents: false,
  partialPrefetching: false,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  reactStrictMode: true,
  // Sem otimizador de imagens: elimina a rota /_next/image (superfície de SSRF/DoS)
  images: { unoptimized: true },
  // node:sqlite e o argon2 nativo ficam fora do bundle
  serverExternalPackages: ["qrcode"],
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
