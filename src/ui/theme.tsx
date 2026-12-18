import { CliRenderEvents, RGBA, type ColorInput, type ThemeMode } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createContext, createMemo, createSignal, onCleanup, useContext, type Accessor, type JSX } from "solid-js"
import { isBuiltinTheme, type BuiltinTheme, type Config } from "../config/config"

/**
 * Named color tokens. Components only ever use these, never raw colors.
 *
 * Surfaces are layered rather than outlined: `bg` (chat area) → `surface` (sidebar)
 * → `surfaceHigh` (dialogs, toasts) → `input`. Accent bars (`borders.ts`) mark focus.
 *
 * Values are `ColorInput` (hex string or RGBA) so a future `terminal` theme can use
 * the terminal's own palette via `RGBA.fromIndex()` / `RGBA.defaultForeground()`.
 */
export interface Theme {
  name: string
  bg: ColorInput
  surface: ColorInput
  surfaceHigh: ColorInput
  input: ColorInput
  /** Dims the app behind dialogs. */
  backdrop: ColorInput
  divider: ColorInput
  text: ColorInput
  muted: ColorInput
  faint: ColorInput
  accent: ColorInput
  selectedBg: ColorInput
  selectedText: ColorInput
  selectedMuted: ColorInput
  /** Accent bar on your own messages. */
  outgoing: ColorInput
  /** Accent bar on others' messages. */
  incoming: ColorInput
  unreadBadge: ColorInput
  unreadBadgeText: ColorInput
  bubbleIn: ColorInput
  bubbleOut: ColorInput
  /** Behind the bubbles (the area wallpapers are drawn on). */
  chatBackdrop: ColorInput
  /** Wallpaper art color: barely visible on `chatBackdrop`. */
  wallpaper: ColorInput
  /** Text and hover state for clickable header buttons. */
  button: ColorInput
  buttonHover: ColorInput
  /** Links, mentions and hashtags in messages. */
  link: ColorInput
  /** Inline code and code blocks. */
  code: ColorInput
  codeBg: ColorInput
  /** Hidden spoiler text. */
  spoiler: ColorInput
  /** The login QR code: always dark on light so phones can read it. */
  qrDark: ColorInput
  qrLight: ColorInput
  info: ColorInput
  success: ColorInput
  warning: ColorInput
  error: ColorInput
}

export type ThemeToken = Exclude<keyof Theme, "name">

// Use the original palette accents with quieter selection and bubble backgrounds
// so links, code and timestamps stay readable on both sides of a conversation.
type Palette = Pick<Theme, "bg" | "surface" | "surfaceHigh" | "input" | "divider" | "text" | "muted" | "faint"
  | "accent" | "selectedBg" | "bubbleOut" | "wallpaper" | "link" | "code" | "success" | "warning" | "error">

function scheme(name: BuiltinTheme, p: Palette): Theme {
  return {
    ...p, name,
    backdrop: RGBA.fromInts(0, 0, 0, 150),
    selectedText: p.text,
    selectedMuted: p.text,
    outgoing: p.accent,
    incoming: p.faint,
    unreadBadge: p.accent,
    unreadBadgeText: p.bg,
    bubbleIn: p.surface,
    chatBackdrop: p.bg,
    button: p.muted,
    buttonHover: p.surfaceHigh,
    codeBg: p.bg,
    spoiler: p.faint,
    qrDark: "#000000",
    qrLight: "#FFFFFF",
    info: p.link,
  }
}

export const builtinThemes: Record<BuiltinTheme, Theme> = {
  dark: {
    name: "dark",
    bg: "#0E1621",
    surface: "#17212B",
    surfaceHigh: "#1F2B38",
    input: "#1A2531",
    backdrop: RGBA.fromInts(0, 0, 0, 150),
    divider: "#253241",
    text: "#E9EEF3",
    muted: "#7D8E9F",
    faint: "#56677A",
    accent: "#6AB3F3",
    selectedBg: "#2B5278",
    selectedText: "#FFFFFF",
    selectedMuted: "#B9CBE0",
    outgoing: "#6AB3F3",
    incoming: "#3A4B5D",
    unreadBadge: "#4FAE4E",
    unreadBadgeText: "#FFFFFF",
    bubbleIn: "#182533",
    bubbleOut: "#2B5278",
    chatBackdrop: "#0E1621",
    wallpaper: "#22344A",
    button: "#7D8E9F",
    buttonHover: "#1F2B38",
    link: "#6AB3F3",
    code: "#E5A84D",
    codeBg: "#17212B",
    spoiler: "#56677A",
    qrDark: "#000000",
    qrLight: "#FFFFFF",
    info: "#6AB3F3",
    success: "#4FAE4E",
    warning: "#E5A84D",
    error: "#E5484D",
  },
  light: {
    name: "light",
    bg: "#FFFFFF",
    surface: "#F1F3F5",
    surfaceHigh: "#FFFFFF",
    input: "#F4F6F8",
    backdrop: RGBA.fromInts(0, 0, 0, 90),
    divider: "#DDE2E7",
    text: "#0F1419",
    muted: "#6B7785",
    faint: "#A0AAB4",
    accent: "#2A86DB",
    selectedBg: "#3390EC",
    selectedText: "#FFFFFF",
    selectedMuted: "#DCEBFB",
    outgoing: "#3390EC",
    incoming: "#C9D2DB",
    unreadBadge: "#4FAE4E",
    unreadBadgeText: "#FFFFFF",
    bubbleIn: "#FFFFFF",
    bubbleOut: "#DCF1FF",
    chatBackdrop: "#E7EEF4",
    wallpaper: "#C5D3E0",
    button: "#6B7785",
    buttonHover: "#E7EBEF",
    link: "#2A86DB",
    code: "#B4532A",
    codeBg: "#F1F3F5",
    spoiler: "#A0AAB4",
    qrDark: "#000000",
    qrLight: "#FFFFFF",
    info: "#2A86DB",
    success: "#2E8B57",
    warning: "#B7791F",
    error: "#D93F3F",
  },
  nord: scheme("nord", {
    bg: "#2E3440", surface: "#3B4252", surfaceHigh: "#404859", input: "#353C4B", divider: "#4C566A",
    text: "#ECEFF4", muted: "#C1CCDC", faint: "#98A6BD", accent: "#88C0D0",
    selectedBg: "#455E7A", bubbleOut: "#32495E", wallpaper: "#404A5B",
    link: "#8FBCDF", code: "#EBCB8B", success: "#A3BE8C", warning: "#EBCB8B", error: "#E58A94",
  }),
  everforest: scheme("everforest", {
    bg: "#2D353B", surface: "#343F44", surfaceHigh: "#3D484D", input: "#272E33", divider: "#4F585E",
    text: "#D3C6AA", muted: "#B5BDA8", faint: "#9DA9A0", accent: "#A7C080",
    selectedBg: "#43564B", bubbleOut: "#3C4841", wallpaper: "#3E4849",
    link: "#83C092", code: "#DBBC7F", success: "#A7C080", warning: "#E69875", error: "#E67E80",
  }),
  dracula: scheme("dracula", {
    bg: "#282A36", surface: "#303341", surfaceHigh: "#383B4C", input: "#21222C", divider: "#44475A",
    text: "#F8F8F2", muted: "#B9BEDB", faint: "#949DC4", accent: "#BD93F9",
    selectedBg: "#50436C", bubbleOut: "#413755", wallpaper: "#3B3D50",
    link: "#8BE9FD", code: "#FF79C6", success: "#50FA7B", warning: "#FFB86C", error: "#FF5555",
  }),
  "one-dark": scheme("one-dark", {
    bg: "#282C34", surface: "#21252B", surfaceHigh: "#323842", input: "#1B1D23", divider: "#3E4451",
    text: "#ABB2BF", muted: "#A0A9BA", faint: "#8993A5", accent: "#61AFEF",
    selectedBg: "#2C4059", bubbleOut: "#293D4F", wallpaper: "#393F4B",
    link: "#56B6C2", code: "#E5C07B", success: "#98C379", warning: "#D19A66", error: "#E06C75",
  }),
  github: scheme("github", {
    bg: "#0D1117", surface: "#161B22", surfaceHigh: "#21262D", input: "#010409", divider: "#30363D",
    text: "#E6EDF3", muted: "#A5B0BC", faint: "#8B949E", accent: "#58A6FF",
    selectedBg: "#1F416B", bubbleOut: "#122D4A", wallpaper: "#1E2732",
    link: "#79C0FF", code: "#D2A8FF", success: "#3FB950", warning: "#D29922", error: "#F85149",
  }),
  "synthwave-84": scheme("synthwave-84", {
    bg: "#262335", surface: "#2D2940", surfaceHigh: "#36304B", input: "#201D2E", divider: "#51486A",
    text: "#F8F8F2", muted: "#C4B9DB", faint: "#A096BA", accent: "#FF7EDB",
    selectedBg: "#623C73", bubbleOut: "#453258", wallpaper: "#403450",
    link: "#36F9F6", code: "#FEDE5D", success: "#72F1B8", warning: "#FF8B39", error: "#FE4450",
  }),
}

/** Telegram's per-peer accent colors, used for avatar initials and sender names. Same in every theme. */
export const peerColors = ["#E17076", "#FAA774", "#A695E7", "#7BC862", "#6EC9CB", "#65AADD", "#EE7AAE"] as const

export const peerColor = (id: number) => peerColors[Math.abs(id) % peerColors.length]!

const tokens = Object.keys(builtinThemes.dark).filter((k) => k !== "name") as ThemeToken[]

/** Pick the active theme. `mode` is the terminal's detected background (null if unknown). */
export function resolveTheme(config: Pick<Config, "theme" | "themes">, mode: ThemeMode | null): { theme: Theme; warning?: string } {
  const name = config.theme === "auto" ? (mode ?? "dark") : config.theme
  if (name === "dark" || name === "light") return { theme: builtinThemes[name] }
  // Preserve existing custom themes that happen to share a new preset's name.
  const custom = Object.hasOwn(config.themes, name) ? config.themes[name] : undefined
  if (!custom && isBuiltinTheme(name)) return { theme: builtinThemes[name] }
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