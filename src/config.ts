import { homedir } from "node:os"
import { join } from "node:path"

/** Where teletty keeps its data (session database etc.), following XDG conventions. */
export const dataDir = join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "teletty")

/** mtcute SQLite session file. Contains your Telegram auth key — treat it like a password. */
export const sessionPath = join(dataDir, "session")

export interface TelegramCredentials {
  apiId: number
  apiHash: string
}

/**
 * API credentials from https://my.telegram.org/apps.
 * Bun loads `.env` automatically; see `.env.example`.
 */
export function readCredentials(env: Record<string, string | undefined> = process.env): TelegramCredentials | null {
  const apiId = Number(env.TELETTY_API_ID)
  const apiHash = env.TELETTY_API_HASH
  if (!Number.isInteger(apiId) || apiId <= 0 || !apiHash) return null
  return { apiId, apiHash }
}