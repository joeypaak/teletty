export interface ApiCredentials {
  apiId: number
  apiHash: string
}

/**
 * teletty's own keys are injected into release builds at build time
 * (`bun build --define TELETTY_BUILD_API_ID=...`), never committed (docs/PLAN.md, Q42).
 * During development they come from `.env`, which Bun loads automatically.
 */
declare const TELETTY_BUILD_API_ID: string | undefined
declare const TELETTY_BUILD_API_HASH: string | undefined

const built = () => ({
  id: typeof TELETTY_BUILD_API_ID === "string" ? TELETTY_BUILD_API_ID : undefined,
  hash: typeof TELETTY_BUILD_API_HASH === "string" ? TELETTY_BUILD_API_HASH : undefined,
})

/** User-supplied keys (env) win over built-in ones. */
export function readCredentials(env: Record<string, string | undefined> = process.env): ApiCredentials | null {
  const b = built()
  const apiId = Number(env.TELETTY_API_ID || b.id)
  const apiHash = env.TELETTY_API_HASH || b.hash
  if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash) return null
  return { apiId, apiHash }
}