import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Die Zustimmung für KI-Programme darf niemand unsichtbar in eine fremde Seite einbetten.
  headers: async () => [{
    source: '/verbinden',
    headers: [
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
    ],
  }],
};

export default nextConfig;
