import type { NextConfig } from 'next'

const pages = process.env.GITHUB_PAGES === 'true'
// Static Pages and explicitly requested local testing contain fictional
// investor data only. The ordinary build always uses employee sign-in.
const sample = pages || (process.env.NODE_ENV !== 'production' && process.env.V6_SAMPLE_MODE === 'true')

const config: NextConfig = {
  env: { NEXT_PUBLIC_V6_SAMPLE_MODE: sample ? 'true' : 'false' },
  ...(pages ? { output: 'export', basePath: '/V6-Portfolio-360', images: { unoptimized: true } } : {}),
}
export default config
