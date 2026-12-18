import { homedir } from "node:os"
import { join } from "node:path"

export interface Paths {
  configFile: string
  /** User ASCII-art wallpapers (*.txt). */
  wallpaperDir: string
  /** Per-account data: TDLib database and files. */
  accountDir(account: string): string
  /** In-app choices (sidebar width, message layout…), separate from the user's config.toml. */
  preferencesFile: string
  logDir: string
  /** Rebuildable data: composed highlight queries and downloaded grammars. */
  cacheDir: string
}

/** XDG base directories (also used on macOS, like most terminal tools). */
export function resolvePaths(env: Record<string, string | undefined> = process.env): Paths {
  const home = homedir()
  const configDir = join(env.XDG_CONFIG_HOME || join(home, ".config"), "teletty")
  const data = env.TELETTY_DATA_DIR || join(env.XDG_DATA_HOME || join(home, ".local", "share"), "teletty")
  const state = join(env.XDG_STATE_HOME || join(home, ".local", "state"), "teletty")
  return {
    configFile: env.TELETTY_CONFIG || join(configDir, "config.toml"),
    wallpaperDir: join(configDir, "wallpapers"),
    accountDir: (account) => join(data, "accounts", account),
    preferencesFile: join(state, "preferences.json"),
    logDir: state,
    cacheDir: env.TELETTY_CACHE_DIR || join(env.XDG_CACHE_HOME || join(home, ".cache"), "teletty"),
  }
}