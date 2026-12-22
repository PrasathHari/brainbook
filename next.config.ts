import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Standard Next.js configuration
  distDir: process.env.NEXT_DIST_DIR || '.next',
  allowedDevOrigins: ['[IP_ADDRESS]']
};

export default nextConfig;
