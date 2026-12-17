/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@elysium/shared', '@elysium/scoring', '@elysium/evidence', '@elysium/chain'],
  images: { unoptimized: true },
};

export default nextConfig;
