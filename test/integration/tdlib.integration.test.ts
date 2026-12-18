/**
 * Opt-in: real TDLib against Telegram's *test* servers (docs/PLAN.md, Q22).
 *
 * Telegram disabled the automatic 99966XXXXX test numbers in 2026, so this uses a
 * test-server account you have logged into once with `bun start --test-dc`.
 * The test reuses that session; it never logs in or touches production.
 *
 *   bun run test:integration
 */
import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { readCredentials } from "../../src/config/credentials"
import { getDatabaseKey } from "../../src/config/keychain"
import { resolvePaths } from "../../src/config/paths"
import { nullLogger } from "../../src/log"
import { TdlibService } from "../../src/telegram/tdlib/service"
import type { AuthState, TelegramEvent } from "../../src/telegram/types"

const ACCOUNT = "test-default"
const dir = resolvePaths().accountDir(ACCOUNT)
const creds = readCredentials()
const enabled = process.env.TELETTY_INTEGRATION === "1" && creds !== null && existsSync(join(dir, "db"))

if (process.env.TELETTY_INTEGRATION === "1" && !enabled) {
  console.warn(`integration: skipped. Needs API keys in .env and a test-server login at ${dir} (run \`bun start --test-dc\` once).`)
}

test.skipIf(!enabled)(
  "reuses the test-server session, loads chats and history",
  async () => {
    const key = await getDatabaseKey(ACCOUNT, true)
    const service = new TdlibService(
      {
        ...creds!,
        databaseDir: join(dir, "db"),
        filesDir: join(dir, "files"),
        encryptionKey: key.key,
        useTestDc: true,
        logFile: join(resolvePaths().logDir, "tdlib-integration.log"),
        verbosity: 1,
        appVersion: "integration",
      },
      nullLogger,
    )

    const events: TelegramEvent[] = []
    let auth = { kind: "loading" } as AuthState
    await service.start((e) => {
      events.push(e)
      if (e.type === "auth") auth = e.state
    })

    try {
      for (let i = 0; i < 80 && auth.kind === "loading"; i++) await Bun.sleep(250)
      expect(auth.kind).toBe("ready") // anything else: log in again with `bun start --test-dc`

      await service.loadChats({ kind: "main" }, 20)
      for (let i = 0; i < 20 && !events.some((e) => e.type === "me"); i++) await Bun.sleep(250)
      expect(events.some((e) => e.type === "me")).toBe(true)

      const chat = events.find((e) => e.type === "chat")
      if (chat?.type === "chat") {
        const history = await service.getHistory(chat.chat.id, 0, 10)
        expect(history.every((m, i) => i === 0 || history[i - 1]!.id < m.id)).toBe(true) // oldest first
      }
    } finally {
      await service.close()
    }
  },
  60_000,
)