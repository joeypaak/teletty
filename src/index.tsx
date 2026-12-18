import { createCliRenderer } from "@opentui/core"
import { render } from "@opentui/solid"
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import pkg from "../package.json" with { type: "json" }
import { Root } from "./app"
import { loadConfig } from "./config/config"
import { readCredentials } from "./config/credentials"
import { getDatabaseKey } from "./config/keychain"
import { resolvePaths } from "./config/paths"
import { createFileLogger } from "./log"
import { createPrefsStore, loadPrefs, prefsFromConfig, savePrefsTo } from "./state/prefs"
import { createAppStore } from "./state/store"
import { createUiStore } from "./state/ui"
import { createSyntax } from "./syntax/syntax"
import { DemoService } from "./telegram/demo"
import { TdlibService } from "./telegram/tdlib/service"
import type { TelegramService } from "./telegram/types"
import { resolveBindings } from "./ui/keys"
import { builtinWallpapers, loadUserWallpapers } from "./ui/wallpapers"

const args = new Set(process.argv.slice(2))
if (args.has("--version")) {
  console.log(pkg.version)
  process.exit(0)
}
const debug = args.has("--debug")
const useTestDc = args.has("--test-dc")

const paths = resolvePaths()
mkdirSync(paths.logDir, { recursive: true })
const log = createFileLogger(join(paths.logDir, "teletty.log"), debug ? "debug" : "info")
log.info(`teletty ${pkg.version} starting`)

const { config, warnings } = await loadConfig(paths.configFile)
const bindings = resolveBindings(config.keys)
warnings.push(...bindings.warnings)
const userWallpapers = loadUserWallpapers(paths.wallpaperDir)
warnings.push(...userWallpapers.warnings)
const wallpapers = [...builtinWallpapers, ...userWallpapers.wallpapers.filter((w) => !builtinWallpapers.some((b) => b.name === w.name))]
const prefs = createPrefsStore(loadPrefs(paths.preferencesFile, prefsFromConfig(config)), savePrefsTo(paths.preferencesFile))
const syntax = createSyntax({
  cacheDir: join(paths.cacheDir, "syntax"),
  mode: () => prefs.prefs.syntax ?? config.chat.syntax,
  log,
})

async function createTelegram(): Promise<TelegramService> {
  const creds = readCredentials()
  if (args.has("--demo-login")) return new DemoService({ loggedOut: true, password: "demo" })
  if (args.has("--demo")) return new DemoService()
  if (!creds) {
    warnings.push("No Telegram API keys found (see .env.example), so this is demo data.")
    return new DemoService()
  }
  const dir = paths.accountDir(useTestDc ? "test-default" : "default")
  const dbKey = await getDatabaseKey(useTestDc ? "test-default" : "default", existsSync(join(dir, "db")))
  if (dbKey.stored === "none") warnings.push(`Your local Telegram database is not encrypted: ${dbKey.reason}.`)
  return new TdlibService(
    {
      ...creds,
      databaseDir: join(dir, "db"),
      filesDir: join(dir, "files"),
      encryptionKey: dbKey.key,
      useTestDc,
      logFile: join(paths.logDir, "tdlib.log"),
      verbosity: debug ? 4 : 1,
      tdjsonPath: process.env.TELETTY_TDJSON,
      appVersion: pkg.version,
    },
    log,
  )
}

const telegram = await createTelegram()
const store = createAppStore(telegram, log, { cacheLimitMb: config.media.cacheLimitMb })
const ui = createUiStore()

const renderer = await createCliRenderer({
  exitOnCtrlC: false, // Ctrl+C is a keymap command so the Telegram session closes cleanly
  useMouse: true,
  // Kitty keyboard protocol where the terminal has it: Shift+Enter for new lines, instant Esc,
  // unambiguous Alt shortcuts. Other terminals ignore the request.
  useKittyKeyboard: {},
  onDestroy: () => {
    void telegram
      .close()
      .catch((e) => log.error("close failed", e))
      .finally(() => process.exit(0))
  },
})
await renderer.waitForThemeMode(200)

await render(() => (
    <Root
      store={store}
      ui={ui}
      config={config}
      prefs={prefs}
      wallpapers={wallpapers}
      wallpaperDir={paths.wallpaperDir}
      keys={bindings.keys}
      warnings={warnings}
      syntax={syntax}
    />
  ), renderer)