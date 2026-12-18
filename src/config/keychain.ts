import { randomBytes } from "node:crypto"

const SERVICE = "teletty"

export type DatabaseKey = { key: string; stored: "keychain" } | { key: ""; stored: "none"; reason: string }

/**
 * Database encryption key for one account, kept in the OS credential store
 * (macOS Keychain, Linux Secret Service) via `Bun.secrets` (docs/PLAN.md, Q15).
 *
 * If no credential store is available the database is left unencrypted and the
 * caller warns the user. A key that was stored but has since disappeared is an
 * error: opening the database with a new key would fail, so we never silently
 * replace it.
 */
export async function getDatabaseKey(account: string, databaseExists: boolean): Promise<DatabaseKey> {
  const name = `database-key:${account}`
  try {
    const existing = await Bun.secrets.get({ service: SERVICE, name })
    if (existing) return { key: existing, stored: "keychain" }
    if (databaseExists) {
      return { key: "", stored: "none", reason: "an existing database has no key in the credential store; opening it unencrypted" }
    }
    const key = randomBytes(32).toString("base64")
    await Bun.secrets.set({ service: SERVICE, name, value: key })
    return { key, stored: "keychain" }
  } catch (e) {
    return { key: "", stored: "none", reason: `no OS credential store available (${e instanceof Error ? e.message : e})` }
  }
}