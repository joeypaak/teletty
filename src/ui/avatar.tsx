import { Match, Switch } from "solid-js"
import type { TelegramState } from "../state/reducer"
import type { Photo } from "../telegram/types"
import { peerColor, useTheme } from "./theme"

/** Resolved avatar mode: real photos only where the terminal can draw images. */
export type AvatarDisplay = "photos" | "initials" | "off"

/** Avatar size in cells. Terminal cells are about twice as tall as wide, so 4×2 looks square. */
export const AVATAR = { width: 4, height: 2 } as const

export function initials(title: string): string {
  const words = title
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const letters = words.length >= 2 ? [words[0]!, words.at(-1)!].map((w) => [...w][0]) : [...(words[0] ?? "?")].slice(0, 1)
  return letters.join("").toUpperCase() || "?"
}

/**
 * A chat or user picture. Shows the downloaded photo, the inline minithumbnail while
 * it downloads, or Telegram-style colored initials when images aren't available.
 */
export function Avatar(props: {
  id: number
  title: string
  photo?: Photo
  tg: TelegramState
  display: AvatarDisplay
  onNeedFile: (fileId: number) => void
  width?: number
  height?: number
}) {
  const theme = useTheme()
  const w = () => props.width ?? AVATAR.width
  const h = () => props.height ?? AVATAR.height
  const file = () => (props.photo ? props.tg.files[props.photo.fileId] : undefined)
  const source = () => {
    if (props.display !== "photos" || !props.photo) return undefined
    const f = file()
    if (f?.done && f.path) return f.path
    props.onNeedFile(props.photo.fileId)
    return props.photo.minithumbnail ? Buffer.from(props.photo.minithumbnail, "base64") : undefined
  }

  return (
    <Switch
      fallback={
        <box width={w()} height={h()} flexShrink={0} backgroundColor={peerColor(props.id)} alignItems="center" justifyContent="center">
          <text fg={theme().selectedText}>
            <b>{initials(props.title)}</b>
          </text>
        </box>
      }
    >
      <Match when={props.display === "off"}>{null}</Match>
      <Match when={source()}>{(src: () => string | Buffer) => <image source={src()} fit="cover" width={w()} height={h()} flexShrink={0} />}</Match>
    </Switch>
  )
}