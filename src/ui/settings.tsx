import { useTerminalDimensions } from "@opentui/solid"
import type { Config } from "../config/config"
import { prefsFromConfig, SIDEBAR_MAX, SIDEBAR_MIN, type PrefsStore } from "../state/prefs"
import type { UiStore } from "../state/ui"
import { ellipsize } from "./format"
import { Menu, type MenuItem } from "./menu"
import { useTheme } from "./theme"
import type { Wallpaper } from "./wallpapers"

export function Settings(props: { config: Config; store: PrefsStore; ui: UiStore; wallpapers: Wallpaper[] }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const { prefs, update } = props.store
  const config = props.config
  const depth = props.ui.overlays().length
  const label = (value: string) => value === "auto" ? "Automatic" : value.charAt(0).toUpperCase() + value.slice(1)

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
        </box>
      ),
    })
  }

  function setting<T extends string | number>(
    title: string, current: T, values: readonly T[], apply: (value: T) => void,
    format: (value: T) => string = value => label(String(value)),
  ): MenuItem {
    return {
      label: title,
      hint: ellipsize(format(current), Math.max(5, Math.min(22, dims().width - 32))) + " ›",
      run: () => choose(title, values.map(value => ({
        label: format(value), hint: value === current ? "✓" : "", run: () => apply(value),
      })), Math.max(0, values.indexOf(current))),
    }
  }

  const themes = [...new Set(["auto", "dark", "light", ...Object.keys(config.themes)])]
  const wallpapers = [...new Set(["none", ...props.wallpapers.map(w => w.name)])]
  const widths = Array.from({ length: SIDEBAR_MAX - SIDEBAR_MIN + 1 }, (_, i) => SIDEBAR_MIN + i)
  const items = (): MenuItem[] => [
    setting("Theme", prefs.theme ?? config.theme, themes, theme => update({ theme })),
    setting("Message layout", prefs.messageLayout, ["list", "bubbles"], messageLayout => update({ messageLayout })),
    setting("Wallpaper", prefs.wallpaper, wallpapers, wallpaper =>
      update(wallpaper === "none" ? { wallpaper } : { wallpaper, messageLayout: "bubbles" })),
    setting("Profile pictures", prefs.avatars ?? config.chat.avatars, ["auto", "photos", "initials", "off"], avatars => update({ avatars })),
    setting("Media", prefs.images ?? config.media.images, ["inline", "cards"], images => update({ images })),
    {
      label: "Sidebar", hint: prefs.sidebarVisible ? "Shown" : "Hidden",
      run: () => update({ sidebarVisible: !prefs.sidebarVisible }),
    },
    setting("Sidebar width", prefs.sidebarWidth, widths, sidebarWidth => update({ sidebarWidth }), width => `${width} columns`),
    setting("Archive row", prefs.archive, ["collapsed", "expanded", "hidden"], archive => update({ archive })),
    {
      label: "Restore defaults…",
      run: () => choose("Restore settings from config.toml?", [
        { label: "Cancel", run: () => {} },
        { label: "Restore defaults", danger: true, run: () => update({
          ...prefsFromConfig(config), theme: undefined, avatars: undefined, images: undefined,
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