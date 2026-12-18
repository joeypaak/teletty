/**
 * One-time interactive login in the plain terminal (outside the TUI).
 * Stores the session in ~/.local/share/teletty so `bun start` can reuse it.
 */
import { mkdir } from "node:fs/promises"
import { dataDir, readCredentials, sessionPath } from "./config"
import { createClient } from "./telegram/mtcute"

const creds = readCredentials()
if (!creds) {
  console.error("Missing TELETTY_API_ID / TELETTY_API_HASH. Get them at https://my.telegram.org/apps and put them in .env")
  process.exit(1)
}

await mkdir(dataDir, { recursive: true })
const tg = createClient(creds)
const me = await tg.start({
  phone: () => tg.input("Phone number (international format) > "),
  code: () => tg.input("Login code > "),
  password: () => tg.input("2FA password > "),
})
console.log(`Logged in as ${me.displayName}. Session saved to ${sessionPath}`)
await tg.destroy()