/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  // Shared workspace packages ship TypeScript source.
  transpilePackages: ['@devquest/api-client', '@devquest/contracts', '@devquest/cards'],
  experimental: {
    optimizePackageImports: ['lucide-react'],
    // resvg is a native module; the card route reads its font from disk.
    serverComponentsExternalPackages: ['@resvg/resvg-js'],
    outputFileTracingIncludes: { '/card/[login]/[file]': ['./assets/fonts/**'] },
  },
  // Old URLs from before the API split.
  async redirects() {
    return [
      { source: '/issues-list', destination: '/issues', permanent: true },
      { source: '/profile/:username', destination: '/u/:username', permanent: true },
      { source: '/repositories/discover', destination: '/repositories/explore', permanent: true },
      { source: '/repositories/advanced', destination: '/repositories/explore', permanent: true },
    ]
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        ],
      },
    ]
  },
}

export default nextConfig
