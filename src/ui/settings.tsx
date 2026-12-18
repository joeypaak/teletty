import { useTerminalDimensions } from "@opentui/solid"
import { Show } from "solid-js"
import { themeNames, isBuiltinTheme, syntaxModes, type Config, type SyntaxMode } from "../config/config"
import { prefsFromConfig, type PrefsStore } from "../state/prefs"
import type { UiStore } from "../state/ui"
import { ellipsize } from "./format"
import { Menu, type MenuItem } from "./menu"
import { resolveTheme, useTheme } from "./theme"
import type { Wallpaper } from "./wallpapers"

export function Settings(props: { config: Config; store: PrefsStore; ui: UiStore; wallpapers: Wallpaper[] }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const { prefs, update } = props.store
  const config = props.config
  const depth = props.ui.overlays().length
  const label = (value: string) => value === "auto" ? "Automatic" : value.charAt(0).toUpperCase() + value.slice(1)

  const notes: Record<string, string> = {
    "Syntax highlighting": "Extended downloads pinned grammars.",
  }

  function choose(title: string, items: MenuItem[], selected = 0) {
    let close = () => {}
    close = props.ui.openOverlay({
      placement: "center", title, width: 44,
      render: () => (
        <box gap={1}>
          <box flexDirection="row" justifyContent="space-between">
            <text fg={theme().accent} onMouseDown={() => close()}>← Settings</text>
            <text fg={theme().muted}>{title === "Wallpaper" ? "For bubbles" : ""}</text>
          </box>
          <Menu items={items} maxRows={12} initialIndex={selected} onClose={() => close()} />
          <Show when={notes[title]}>
            {(note: () => string) => <text fg={theme().muted}>{note()}</text>}
          </Show>
        </box>
      ),
    })
  }

  function setting<T extends string>(
    title: string, current: T, values: readonly T[], apply: (value: T) => void,
    format: (value: T) => string = label, swatches?: (value: T) => MenuItem["swatches"],
  ): MenuItem {
    return {
      label: title,
      hint: ellipsize(format(current), Math.max(5, Math.min(22, dims().width - 32))) + " ›",
      run: () => choose(title, values.map(value => ({
        label: format(value), swatches: swatches?.(value), hint: value === current ? "✓" : "", run: () => apply(value),
      })), Math.max(0, values.indexOf(current))),
    }
  }

  const themes = [...new Set(["auto", ...Object.keys(themeNames), ...Object.keys(config.themes)])]
  const themeLabel = (name: string) => isBuiltinTheme(name) ? themeNames[name] : label(name)
  const palette = (name: string) => {
    if (name === "auto") return
    const { theme: t } = resolveTheme({ theme: name, themes: config.themes }, null)
    return [t.bg, t.text, t.accent, t.code, t.success]
  }
  const syntaxLabel = (mode: SyntaxMode) => ({ off: "Off", bundled: "Bundled only", extended: "Extended" })[mode]
  const wallpapers = [...new Set(["none", ...props.wallpapers.map(w => w.name)])]
  const items = (): MenuItem[] => [
    setting("Theme", prefs.theme ?? config.theme, themes, theme => update({ theme }), themeLabel, palette),
    setting("Message layout", prefs.messageLayout, ["list", "bubbles"], messageLayout => update({ messageLayout })),
    setting("Wallpaper", prefs.wallpaper, wallpapers, wallpaper =>
      update(wallpaper === "none" ? { wallpaper } : { wallpaper, messageLayout: "bubbles" })),
    setting("Profile pictures", prefs.avatars ?? config.chat.avatars, ["auto", "photos", "initials", "off"], avatars => update({ avatars })),
    setting("Media", prefs.images ?? config.media.images, ["inline", "cards"], images => update({ images })),
    setting("Syntax highlighting", prefs.syntax ?? config.chat.syntax, syntaxModes, syntax => update({ syntax }), syntaxLabel),
    {
      label: "Sidebar", hint: prefs.sidebarVisible ? "Shown" : "Hidden",
      run: () => update({ sidebarVisible: !prefs.sidebarVisible }),
    },
    setting("Archive row", prefs.archive, ["collapsed", "expanded", "hidden"], archive => update({ archive })),
    {
      label: "Restore defaults…",
      run: () => choose("Restore settings from config.toml?", [
        { label: "Cancel", run: () => {} },
        { label: "Restore defaults", danger: true, run: () => update({
          ...prefsFromConfig(config), theme: undefined, avatars: undefined, images: undefined, syntax: undefined,
        }) },
      ]),
    },
  ]

  return (
    <box gap={1}>
      <Menu scope="settings" enabled={props.ui.overlays().length === depth} items={items()} onClose={() => {}} />
      <text fg={theme().muted} wrapMode="none">Changes are saved automatically.</text>
    </box>
  )
}