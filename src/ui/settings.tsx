import { useTerminalDimensions } from "@opentui/solid"
import { Show } from "solid-js"
import { themeNames, isBuiltinTheme, syntaxModes, type Config, type SyntaxMode } from "../config/config"
import { prefsFromConfig, type PrefsStore } from "../state/prefs"
import type { UiStore } from "../state/ui"
import { ellipsize } from "./format"
import { Menu, type MenuItem } from "./menu"
import { resolveTheme, useTheme } from "./theme"

export function Settings(props: {
  config: Config
  store: PrefsStore
  ui: UiStore
  onLogOut: () => void
  /** Open the keyboard shortcuts list on top of Settings; `hint` is its key (F1). */
  shortcuts: { open: () => void; hint?: string }
}) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const { prefs, update } = props.store
  const config = props.config
  const depth = props.ui.overlays().length
  const label = (value: string) => value === "auto" ? "Automatic" : value.charAt(0).toUpperCase() + value.slice(1)

  const notes: Record<string, string> = {
    "Syntax highlighting": "Extended downloads pinned grammars.",
    "Log out of Telegram?": "Are you sure you want to log out?",
  }

  function choose(title: string, items: MenuItem[], selected = 0) {
    let close = () => {}
    close = props.ui.openOverlay({
      placement: "center", title, width: 44,
      render: () => (
        <box gap={1}>
          <text fg={theme().accent} onMouseDown={() => close()}>← Settings</text>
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
  const items = (): MenuItem[] => [
    setting("Theme", prefs.theme ?? config.theme, themes, theme => update({ theme }), themeLabel, palette),
    setting("Message layout", prefs.messageLayout, ["list", "bubbles"], messageLayout => update({ messageLayout })),
    setting("Profile pictures", prefs.avatars ?? config.chat.avatars, ["auto", "photos", "initials", "off"], avatars => update({ avatars })),
    setting("Media", prefs.images ?? config.media.images, ["inline", "cards"], images => update({ images })),
    setting("Syntax highlighting", prefs.syntax ?? config.chat.syntax, syntaxModes, syntax => update({ syntax }), syntaxLabel),
    {
      label: "Sidebar", hint: prefs.sidebarVisible ? "Shown" : "Hidden",
      run: () => update({ sidebarVisible: !prefs.sidebarVisible }),
    },
    setting("Archive row", prefs.archive, ["collapsed", "expanded", "hidden"], archive => update({ archive })),
    { label: "Keyboard shortcuts", hint: `${props.shortcuts.hint ? `${props.shortcuts.hint} ` : ""}›`, run: props.shortcuts.open },
    {
      label: "Restore defaults…",
      run: () => choose("Restore settings from config.toml?", [
        { label: "Cancel", run: () => {} },
        { label: "Restore defaults", danger: true, run: () => update({
          ...prefsFromConfig(config), theme: undefined, avatars: undefined, images: undefined, syntax: undefined,
        }) },
      ]),
    },
    {
      label: "Log out…",
      danger: true,
      run: () => choose("Log out of Telegram?", [
        { label: "Cancel", run: () => {} },
        { label: "Log out", danger: true, run: () => props.onLogOut() },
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