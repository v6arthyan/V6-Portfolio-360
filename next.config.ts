import type { NextConfig } from 'next'

const config: NextConfig = process.env.GITHUB_PAGES === 'true'
  ? { output: 'export', basePath: '/V6-Portfolio-360', images: { unoptimized: true } }
  : {}

export default config
