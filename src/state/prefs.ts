import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { createStore } from "solid-js/store"
import type { Config, MessageLayout } from "../config/config"

/**
 * Choices made inside the app (toggle the sidebar, drag its edge, switch to bubbles,
 * pick a wallpaper). They're remembered in `preferences.json` and override the
 * defaults from config.toml, which teletty never rewrites.
 */
export interface Prefs {
  sidebarVisible: boolean
  sidebarWidth: number
  messageLayout: MessageLayout
  wallpaper: string
}

export const SIDEBAR_MIN = 24
export const SIDEBAR_MAX = 80

export const prefsFromConfig = (config: Config): Prefs => ({
  sidebarVisible: config.layout.sidebar,
  sidebarWidth: config.layout.chatListWidth,
  messageLayout: config.chat.layout,
  wallpaper: config.chat.wallpaper,
})

/** Merge saved preferences over the config defaults, ignoring anything malformed. */
export function mergePrefs(defaults: Prefs, saved: unknown): Prefs {
  const p = { ...defaults }
  if (typeof saved !== "object" || saved === null) return p
  const s = saved as Record<string, unknown>
  if (typeof s.sidebarVisible === "boolean") p.sidebarVisible = s.sidebarVisible
  if (typeof s.sidebarWidth === "number" && s.sidebarWidth >= SIDEBAR_MIN && s.sidebarWidth <= SIDEBAR_MAX) p.sidebarWidth = Math.round(s.sidebarWidth)
  if (s.messageLayout === "list" || s.messageLayout === "bubbles") p.messageLayout = s.messageLayout
  if (typeof s.wallpaper === "string" && s.wallpaper) p.wallpaper = s.wallpaper
  return p
}

export function loadPrefs(path: string, defaults: Prefs): Prefs {
  try {
    return mergePrefs(defaults, JSON.parse(readFileSync(path, "utf8")))
  } catch {
    return defaults
  }
}

export function savePrefsTo(path: string) {
  return (prefs: Prefs) => {
    try {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, JSON.stringify(prefs, null, 2) + "\n")
    } catch {
      // Losing a preference is not worth crashing over.
    }
  }
}

export function createPrefsStore(initial: Prefs, save: (prefs: Prefs) => void = () => {}) {
  const [prefs, setPrefs] = createStore<Prefs>({ ...initial })
  return {
    prefs,
    /** Change preferences. Pass `persist: false` for intermediate values (e.g. while dragging). */
    update(patch: Partial<Prefs>, persist = true) {
      setPrefs(patch)
      if (persist) save({ ...prefs })
    },
  }
}

export type PrefsStore = ReturnType<typeof createPrefsStore>