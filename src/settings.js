import { loadEnvFile } from 'node:process'

export function settings() {
  try { loadEnvFile() }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  return {
    provider: process.env.ROUTER_PROVIDER || 'mock',
    dataDir: process.env.ROUTER_DATA_DIR || 'data',
    providerOptions: {
      baseUrl: process.env.ROUTER_BASE_URL || undefined,
      model: process.env.ROUTER_MODEL || undefined,
      apiKey: process.env.ROUTER_API_KEY || undefined,
      timeout: Number(process.env.ROUTER_TIMEOUT_MS || 20_000)
    }
  }
}
