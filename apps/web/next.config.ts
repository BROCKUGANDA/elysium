import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@elysium/shared', '@elysium/scoring', '@elysium/evidence', '@elysium/chain'],
  images: { unoptimized: true },
};

export default nextConfig;
