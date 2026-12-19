import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { createStore } from "solid-js/store"
import { syntaxModes, type ArchiveMode, type AvatarMode, type Config, type ImageMode, type MessageLayout, type SyntaxMode } from "../config/config"

/**
 * Choices made inside the app (toggle the sidebar, drag its edge, switch to bubbles).
 * They're remembered in `preferences.json` and override the
 * defaults from config.toml, which teletty never rewrites.
 */
export interface Prefs {
  /** Absent until explicitly chosen; otherwise follow config.toml. */
  theme?: string
  avatars?: AvatarMode
  images?: ImageMode
  syntax?: SyntaxMode
  sidebarVisible: boolean
  sidebarWidth: number
  messageLayout: MessageLayout
  /** The archive row at the top of the chat list. */
  archive: ArchiveMode
}

/** Collapsed avatar-only sidebar width. */
export const SIDEBAR_COMPACT_WIDTH = 8
/** Dragging the divider to or below this column snaps to SIDEBAR_COMPACT_WIDTH. */
export const SIDEBAR_SNAP = 16
export const SIDEBAR_MIN = 24
export const SIDEBAR_MAX = 80

export const prefsFromConfig = (config: Config): Prefs => ({
  sidebarVisible: config.layout.sidebar,
  sidebarWidth: config.layout.chatListWidth,
  messageLayout: config.chat.layout,
  archive: config.chatList.archive,
})

/** Merge saved preferences over the config defaults, ignoring anything malformed. */
export function mergePrefs(defaults: Prefs, saved: unknown): Prefs {
  const p = { ...defaults }
  if (typeof saved !== "object" || saved === null) return p
  const s = saved as Record<string, unknown>
  if (typeof s.theme === "string" && s.theme.trim()) p.theme = s.theme
  if (s.avatars === "auto" || s.avatars === "photos" || s.avatars === "initials" || s.avatars === "off") p.avatars = s.avatars
  if (s.images === "inline" || s.images === "cards") p.images = s.images
  if ((syntaxModes as unknown[]).includes(s.syntax)) p.syntax = s.syntax as SyntaxMode
  if (typeof s.sidebarVisible === "boolean") p.sidebarVisible = s.sidebarVisible
  if (
    typeof s.sidebarWidth === "number" &&
    (Math.round(s.sidebarWidth) === SIDEBAR_COMPACT_WIDTH || (s.sidebarWidth >= SIDEBAR_MIN && s.sidebarWidth <= SIDEBAR_MAX))
  ) {
    p.sidebarWidth = Math.round(s.sidebarWidth)
  }
  if (s.messageLayout === "list" || s.messageLayout === "bubbles") p.messageLayout = s.messageLayout
  if (s.archive === "collapsed" || s.archive === "expanded" || s.archive === "hidden") p.archive = s.archive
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