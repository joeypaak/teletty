import { builtinLayouts, isBuiltinLayout, type BuiltinLayout } from "../ui/key-layouts"

/**
 * User settings from `~/.config/teletty/config.toml`.
 * Unknown keys and bad values never stop startup: they become warnings shown as toasts.
 */

export type ArchiveMode = "collapsed" | "expanded" | "hidden"
export type ImageMode = "inline" | "cards"
export type MessageLayout = "list" | "bubbles"
export type AvatarMode = "auto" | "photos" | "initials" | "off"
/** Code-block highlighting: none, the grammars shipped with teletty, or those plus pinned downloads. */
export type SyntaxMode = "off" | "bundled" | "extended"
export const syntaxModes: readonly SyntaxMode[] = ["off", "bundled", "extended"]


export const themeNames = {
  dark: "Dark", light: "Light", nord: "Nord", everforest: "Everforest",
  dracula: "Dracula", "one-dark": "One Dark", github: "GitHub", "synthwave-84": "SynthWave '84",
} as const
export type BuiltinTheme = keyof typeof themeNames
export const isBuiltinTheme = (name: unknown): name is BuiltinTheme => typeof name === "string" && Object.hasOwn(themeNames, name)

export interface ThemeOverride {
  /** Built-in theme to start from. */
  base: BuiltinTheme
  colors: Record<string, string>
}

export interface Config {
  /** "auto" follows the terminal's background; otherwise a built-in or custom theme name. */
  theme: string
  themes: Record<string, ThemeOverride>
  layout: { chatListWidth: number; sidebar: boolean; narrowBreakpoint: number }
  chat: { layout: MessageLayout; avatars: AvatarMode; syntax: SyntaxMode }
  chatList: { archive: ArchiveMode }
  media: { images: ImageMode; cacheLimitMb: number }
  /** Command name → key(s). An empty list unbinds the command. */
  keys: Record<string, string[]>
  /** Shortcuts on non-Latin layouts: built-in character tables, plus the user's character → key map. */
  keyboard: { layouts: BuiltinLayout[]; map: Record<string, string> }
}

export const defaultConfig = (): Config => ({
  theme: "auto",
  themes: {},
  layout: { chatListWidth: 34, sidebar: true, narrowBreakpoint: 80 },
  chat: { layout: "list", avatars: "auto", syntax: "bundled" },
  chatList: { archive: "collapsed" },
  media: { images: "inline", cacheLimitMb: 1024 },
  keys: {},
  keyboard: { layouts: ["korean"], map: {} },
})

export interface LoadedConfig {
  config: Config
  warnings: string[]
}

type Table = Record<string, unknown>
const isTable = (v: unknown): v is Table => typeof v === "object" && v !== null && !Array.isArray(v)
const HEX = /^#[0-9a-fA-F]{6}$/

/** Validate a parsed TOML document. Pure, so it's tested directly. */
export function parseConfig(doc: unknown): LoadedConfig {
  const config = defaultConfig()
  const warnings: string[] = []
  const warn = (path: string, problem: string) => warnings.push(`config: ${path} ${problem}`)
  if (!isTable(doc)) return { config, warnings }

  const int = (path: string, v: unknown, min: number, max: number, set: (n: number) => void) => {
    if (v === undefined) return
    if (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max) set(v)
    else warn(path, `must be a whole number from ${min} to ${max}`)
  }
  const oneOf = <T extends string>(path: string, v: unknown, options: readonly T[], set: (s: T) => void) => {
    if (v === undefined) return
    if (typeof v === "string" && (options as readonly string[]).includes(v)) set(v as T)
    else warn(path, `must be one of: ${options.join(", ")}`)
  }
  const section = (name: string, known: string[]): Table => {
    const v = doc[name]
    if (v === undefined) return {}
    if (!isTable(v)) {
      warn(name, "must be a table")
      return {}
    }
    for (const k of Object.keys(v)) if (!known.includes(k)) warn(`${name}.${k}`, "is not a known setting")
    return v
  }

  for (const k of Object.keys(doc)) {
    if (!["theme", "themes", "layout", "chat", "chat_list", "media", "keys", "keyboard"].includes(k)) warn(k, "is not a known setting")
  }

  if (doc.theme !== undefined) {
    if (typeof doc.theme === "string" && doc.theme) config.theme = doc.theme
    else warn("theme", "must be a theme name")
  }

  const themes = section("themes", Object.keys(isTable(doc.themes) ? doc.themes : {}))
  for (const [name, t] of Object.entries(themes)) {
    if (!isTable(t)) {
      warn(`themes.${name}`, "must be a table")
      continue
    }
    const base = isBuiltinTheme(t.base) ? t.base : "dark"
    if (t.base !== undefined && !isBuiltinTheme(t.base)) warn(`themes.${name}.base`, "must name a built-in theme")
    const colors: Record<string, string> = {}
    for (const [k, v] of Object.entries(t)) {
      if (k === "base") continue
      if (typeof v === "string" && HEX.test(v)) colors[k] = v
      else warn(`themes.${name}.${k}`, "must be a color like #1a2b3c")
    }
    config.themes[name] = { base, colors }
  }

  const layout = section("layout", ["chat_list_width", "sidebar", "narrow_breakpoint"])
  int("layout.chat_list_width", layout.chat_list_width, 8, 80, (n) => (config.layout.chatListWidth = n))
  if (layout.sidebar !== undefined) {
    if (typeof layout.sidebar === "boolean") config.layout.sidebar = layout.sidebar
    else warn("layout.sidebar", "must be true or false")
  }
  int("layout.narrow_breakpoint", layout.narrow_breakpoint, 40, 300, (n) => (config.layout.narrowBreakpoint = n))

  const chat = section("chat", ["layout", "avatars", "syntax_highlighting"])
  oneOf("chat.layout", chat.layout, ["list", "bubbles"] as const, (s) => (config.chat.layout = s))
  oneOf("chat.avatars", chat.avatars, ["auto", "photos", "initials", "off"] as const, (s) => (config.chat.avatars = s))
  oneOf("chat.syntax_highlighting", chat.syntax_highlighting, syntaxModes, (s) => (config.chat.syntax = s))

  const chatList = section("chat_list", ["archive"])
  oneOf("chat_list.archive", chatList.archive, ["collapsed", "expanded", "hidden"] as const, (s) => (config.chatList.archive = s))

  const media = section("media", ["images", "cache_limit_mb"])
  oneOf("media.images", media.images, ["inline", "cards"] as const, (s) => (config.media.images = s))
  int("media.cache_limit_mb", media.cache_limit_mb, 0, 1024 * 1024, (n) => (config.media.cacheLimitMb = n))

  const keys = section("keys", Object.keys(isTable(doc.keys) ? doc.keys : {}))
  for (const [command, v] of Object.entries(keys)) {
    if (typeof v === "string") config.keys[command] = v === "none" ? [] : [v]
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) config.keys[command] = v
    else warn(`keys.${command}`, 'must be a key like "ctrl+k", a list of keys, or "none"')
  }

  const keyboard = section("keyboard", ["layouts", "map"])
  if (keyboard.layouts !== undefined) {
    if (Array.isArray(keyboard.layouts) && keyboard.layouts.every(isBuiltinLayout)) config.keyboard.layouts = [...new Set(keyboard.layouts)]
    else warn("keyboard.layouts", `must be a list of: ${Object.keys(builtinLayouts).join(", ")} (or [] for none)`)
  }
  if (keyboard.map !== undefined) {
    if (!isTable(keyboard.map)) warn("keyboard.map", "must be a table")
    else
      for (const [char, key] of Object.entries(keyboard.map)) {
        // One typed character → one key, as in a binding ("a", "[").
        if ([...char].length === 1 && typeof key === "string" && key.length === 1 && /^[\x21-\x7e]$/.test(key)) config.keyboard.map[char] = key.toLowerCase()
        else warn(`keyboard.map.${char}`, 'must map one character to one key, like "ф" = "a"')
      }
  }

  return { config, warnings }
}

export async function loadConfig(path: string): Promise<LoadedConfig> {
  const file = Bun.file(path)
  if (!(await file.exists())) return { config: defaultConfig(), warnings: [] }
  try {
    return parseConfig(Bun.TOML.parse(await file.text()))
  } catch (e) {
    return { config: defaultConfig(), warnings: [`config: ${path} is not valid TOML (${e instanceof Error ? e.message : e}); using defaults`] }
  }
}