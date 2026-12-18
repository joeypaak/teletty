import { homedir } from "node:os"
import { join } from "node:path"

export interface Paths {
  configFile: string
  /** Per-account data: TDLib database and files. */
  accountDir(account: string): string
  logDir: string
}

/** XDG base directories (also used on macOS, like most terminal tools). */
export function resolvePaths(env: Record<string, string | undefined> = process.env): Paths {
  const home = homedir()
  const config = env.XDG_CONFIG_HOME || join(home, ".config")
  const data = env.TELETTY_DATA_DIR || join(env.XDG_DATA_HOME || join(home, ".local", "share"), "teletty")
  const state = env.XDG_STATE_HOME || join(home, ".local", "state")
  return {
    configFile: env.TELETTY_CONFIG || join(config, "teletty", "config.toml"),
    accountDir: (account) => join(data, "accounts", account),
    logDir: join(state, "teletty"),
  }
}