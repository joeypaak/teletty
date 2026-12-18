import type { SelectRenderable } from "@opentui/core"
import { createMemo, onMount } from "solid-js"
import type { PrefsStore } from "../state/prefs"
import { useTheme } from "./theme"
import type { Wallpaper } from "./wallpapers"

/** Body of the wallpaper dialog. Moving through the list previews it live; Enter or click keeps it. */
export function WallpaperPicker(props: { wallpapers: Wallpaper[]; prefs: PrefsStore; wallpaperDir: string; onDone: () => void }) {
  const theme = useTheme()
  const original = props.prefs.prefs.wallpaper
  const options = createMemo(() => [
    { name: "None", description: "Plain background", value: "none" },
    ...props.wallpapers.map((w) => ({ name: w.name, description: w.source === "builtin" ? "Built in" : "Yours", value: w.name })),
  ])
  const selected = Math.max(0, options().findIndex((o) => o.value === original))
  let list: SelectRenderable | undefined
  // Set after mount: assigning `options` resets the selection, so a selectedIndex prop doesn't stick.
  onMount(() => list?.setSelectedIndex(selected))

  return (
    <box flexDirection="column" gap={1}>
      <select
        ref={list}
        focused
        height={Math.min(options().length * 2, 14)}
        options={options()}
        backgroundColor={theme().surfaceHigh}
        focusedBackgroundColor={theme().surfaceHigh}
        textColor={theme().text}
        focusedTextColor={theme().text}
        selectedBackgroundColor={theme().selectedBg}
        selectedTextColor={theme().selectedText}
        descriptionColor={theme().muted}
        selectedDescriptionColor={theme().selectedMuted}
        showScrollIndicator
        onChange={(_, option) => option && props.prefs.update({ wallpaper: option.value as string }, false)}
        onSelect={(_, option) => {
          if (option) props.prefs.update({ wallpaper: option.value as string })
          props.onDone()
        }}
      />
      <text fg={theme().muted} wrapMode="word">
        {`Add your own: save ASCII art as .txt in ${props.wallpaperDir.replace(process.env.HOME ?? "~", "~")}. You can make some from your own photos at ascii-magic.com.`}
      </text>
    </box>
  )
}