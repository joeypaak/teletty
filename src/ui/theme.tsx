import { CliRenderEvents, type ColorInput, type ThemeMode } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createContext, createMemo, createSignal, onCleanup, useContext, type Accessor, type JSX } from "solid-js"
import type { Config } from "../config/config"

/**
 * Named color tokens. Components only ever use these, never raw colors.
 * Values are `ColorInput` (hex string or RGBA) so a future `terminal` theme can use
 * the terminal's own palette via `RGBA.fromIndex()` / `RGBA.defaultForeground()`.
 */
export interface Theme {
  name: string
  bg: ColorInput
  panel: ColorInput
  border: ColorInput
  borderFocused: ColorInput
  text: ColorInput
  muted: ColorInput
  accent: ColorInput
  selectedBg: ColorInput
  selectedText: ColorInput
  outgoing: ColorInput
  unreadBadge: ColorInput
  unreadBadgeText: ColorInput
  overlayBg: ColorInput
  info: ColorInput
  success: ColorInput
  warning: ColorInput
  error: ColorInput
}

export type ThemeToken = Exclude<keyof Theme, "name">

export const builtinThemes: Record<"dark" | "light", Theme> = {
  dark: {
    name: "dark",
    bg: "#0E1621",
    panel: "#17212B",
    border: "#2B3A4A",
    borderFocused: "#5288C1",
    text: "#E6EBF0",
    muted: "#7F91A4",
    accent: "#6AB2F2",
    selectedBg: "#2B5278",
    selectedText: "#FFFFFF",
    outgoing: "#8BD5CA",
    unreadBadge: "#4FAE4E",
    unreadBadgeText: "#FFFFFF",
    overlayBg: "#1E2C3A",
    info: "#6AB2F2",
    success: "#4FAE4E",
    warning: "#E5A84D",
    error: "#E5484D",
  },
  light: {
    name: "light",
    bg: "#FFFFFF",
    panel: "#F4F4F5",
    border: "#D5DAE0",
    borderFocused: "#3390EC",
    text: "#000000",
    muted: "#707579",
    accent: "#3390EC",
    selectedBg: "#3390EC",
    selectedText: "#FFFFFF",
    outgoing: "#2E8B57",
    unreadBadge: "#4FAE4E",
    unreadBadgeText: "#FFFFFF",
    overlayBg: "#EEF1F4",
    info: "#3390EC",
    success: "#2E8B57",
    warning: "#B7791F",
    error: "#D93F3F",
  },
}

const tokens = Object.keys(builtinThemes.dark).filter((k) => k !== "name") as ThemeToken[]

/** Pick the active theme. `mode` is the terminal's detected background (null if unknown). */
export function resolveTheme(config: Pick<Config, "theme" | "themes">, mode: ThemeMode | null): { theme: Theme; warning?: string } {
  const name = config.theme === "auto" ? (mode ?? "dark") : config.theme
  if (name === "dark" || name === "light") return { theme: builtinThemes[name] }
  const custom = config.themes[name]
  if (!custom) return { theme: builtinThemes[mode ?? "dark"], warning: `config: theme "${name}" doesn't exist; using the default` }
  const unknown = Object.keys(custom.colors).filter((k) => !tokens.includes(k as ThemeToken))
  const theme: Theme = { ...builtinThemes[custom.base], ...custom.colors, name }
  return unknown.length ? { theme, warning: `config: themes.${name} has unknown colors: ${unknown.join(", ")}` } : { theme }
}

const ThemeContext = createContext<Accessor<Theme>>()

/** Provides the active theme and follows the terminal when it switches between dark and light. */
export function ThemeProvider(props: { config: Pick<Config, "theme" | "themes">; onWarning?: (w: string) => void; children: JSX.Element }) {
  const renderer = useRenderer()
  const [mode, setMode] = createSignal<ThemeMode | null>(renderer.themeMode)
  const onMode = (m: ThemeMode) => setMode(m)
  renderer.on(CliRenderEvents.THEME_MODE, onMode)
  onCleanup(() => renderer.off(CliRenderEvents.THEME_MODE, onMode))

  const resolved = createMemo(() => resolveTheme(props.config, mode()))
  const warning = resolved().warning
  if (warning) props.onWarning?.(warning)
  const theme = () => resolved().theme
  return <ThemeContext.Provider value={theme}>{props.children}</ThemeContext.Provider>
}

export function useTheme(): Accessor<Theme> {
  const theme = useContext(ThemeContext)
  if (!theme) throw new Error("useTheme() needs a <ThemeProvider>")
  return theme
}