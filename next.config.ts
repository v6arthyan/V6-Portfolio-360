import type { NextConfig } from 'next'

// GitHub Pages and Cloudflare Workers serve the same fictional-data preview,
// but they require different URL roots. Neither mode enables private data.
const githubPages = process.env.GITHUB_PAGES === 'true'
const cloudflareDemo = process.env.CLOUDFLARE_DEMO === 'true'
const staticDemo = githubPages || cloudflareDemo
const sample = staticDemo || (process.env.NODE_ENV !== 'production' && process.env.V6_SAMPLE_MODE === 'true')

const config: NextConfig = {
  env: {
    NEXT_PUBLIC_V6_SAMPLE_MODE: sample ? 'true' : 'false',
    NEXT_PUBLIC_V6_ACCESS_PORTAL: cloudflareDemo ? 'https://v6-portfolio-360-access.customercare-e45.workers.dev/admin' : '',
  },
  ...(staticDemo ? { output: 'export', images: { unoptimized: true } } : {}),
  ...(githubPages ? { basePath: '/V6-Portfolio-360' } : {}),
}
export default config
