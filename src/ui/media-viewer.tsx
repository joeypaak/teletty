import type { VideoRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { createEffect, createMemo, createSignal, Match, on, onCleanup, Show, Switch } from "solid-js"
import { contentText, displayName } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { FormattedText, Media, Message } from "../telegram/types"
import { clock, duration, ellipsize, fileSize } from "./format"
import { bindingsFor, formatKey, type CommandName } from "./keys"
import { RichText } from "./rich-text"
import { useTheme } from "./theme"

/** One photo or video in the viewer, and the message it belongs to. */
export interface ViewerItem {
  message: Message
  media: Media
}

/** Kinds the viewer shows; files, songs and voice messages open in another app. */
export const viewable = (m: Media) => m.kind === "photo" || m.kind === "video" || m.kind === "animation" || m.kind === "videoNote"

/** Every photo and video in a chat's loaded history, oldest first (albums one by one). */
export function viewerItems(messages: readonly Message[]): ViewerItem[] {
  return messages.flatMap((message) => (message.content.kind === "media" && viewable(message.content.media) ? [{ message, media: message.content.media }] : []))
}

/** Fit a w×h pixel picture inside cols×rows cells (cells are about twice as tall as wide). */
export function fitCells(w: number | undefined, h: number | undefined, cols: number, rows: number): { cols: number; rows: number } {
  if (!w || !h) return { cols, rows }
  const byRows = Math.round((rows * 2 * w) / h)
  return byRows <= cols ? { cols: Math.max(4, byRows), rows } : { cols, rows: Math.max(2, Math.round((cols * h) / w / 2)) }
}

const SEEK = 5

const viewerCommands = ["viewer.prev", "viewer.next", "viewer.play", "viewer.back", "viewer.forward", "viewer.mute", "viewer.external", "viewer.save", "viewer.copy", "viewer.show"] as const satisfies readonly CommandName[]

export interface MediaViewerProps {
  store: AppStore
  /** The chat's photos and videos; re-read as history loads or messages arrive. */
  items: () => ViewerItem[]
  start: ViewerItem
  /** Space for the viewer's content, in cells. */
  width: number
  height: number
  keys: Record<CommandName, string[]>
  onExternal: (item: ViewerItem) => void
  onCopy: (item: ViewerItem) => void
  onSave: (item: ViewerItem) => void
  /** Close the viewer and point at the item's message in the chat. */
  onShow: (item: ViewerItem) => void
  onClose: () => void
}

/**
 * The pop-up viewer: the full-size photo, or the video playing with sound (GIFs loop muted).
 * ←/→ go through the chat's photos and videos. The title bar (sender, time) and Esc come
 * from the overlay; see `viewerTitle`.
 */
export function MediaViewer(props: MediaViewerProps) {
  const theme = useTheme()
  const { tg, actions } = props.store
  // Track the current item by message: the same file can appear several times.
  const [current, setCurrent] = createSignal(props.start.message.id)
  const items = createMemo(() => props.items())
  const index = () => Math.max(0, items().findIndex((i) => i.message.id === current()))
  const item = () => items()[index()] ?? props.start
  const media = () => item().media
  const file = () => tg.files[media().file.id]
  const preview = () => (media().preview ? tg.files[media().preview!.file.id] : undefined)
  const isVideo = () => media().kind !== "photo"
  const loops = () => media().kind === "animation"

  // The whole file, first in line. Leaving a video before it finishes stops its download.
  createEffect(
    on(
      () => media().file.id,
      (id) => {
        actions.downloadFile(id, 32)
        onCleanup(() => {
          if (tg.files[id]?.downloading) void actions.cancelDownload(id)
        })
      },
    ),
  )

  const [muted, setMuted] = createSignal(false)
  const [playing, setPlaying] = createSignal(true)
  const [time, setTime] = createSignal(0)
  const [length, setLength] = createSignal(0)
  let video: VideoRenderable | undefined
  createEffect(on(current, () => (setTime(0), setLength(media().duration ?? 0), setPlaying(true))))

  const go = (delta: number) => {
    const next = items()[index() + delta]
    if (next) setCurrent(next.message.id)
  }
  const copyPhoto = () => {
    if (!isVideo()) props.onCopy(item())
  }
  const toggle = () => {
    if (!video) return
    video.toggle()
    setPlaying(video.playing)
  }
  const seek = (delta: number) => video?.seekBy(delta)

  useBindings(() => ({
    commands: [
      { name: "viewer.prev", run: () => go(-1) },
      { name: "viewer.next", run: () => go(1) },
      { name: "viewer.play", run: toggle },
      { name: "viewer.back", run: () => seek(-SEEK) },
      { name: "viewer.forward", run: () => seek(SEEK) },
      { name: "viewer.mute", run: () => setMuted((m) => !m) },
      { name: "viewer.external", run: () => props.onExternal(item()) },
      { name: "viewer.copy", run: copyPhoto },
      { name: "viewer.save", run: () => props.onSave(item()) },
      { name: "viewer.show", run: () => props.onShow(item()) },
    ],
    bindings: bindingsFor(props.keys, viewerCommands),
  }))

  const caption = (): FormattedText | undefined => {
    const t = contentText(item().message.content)
    return t?.text ? t : undefined
  }
  // Rows: header, picture, controls, caption (up to 3 lines), hints, with gaps.
  const area = () => ({ cols: props.width, rows: Math.max(4, props.height - 7 - (caption() ? 4 : 0)) })
  const box = () => fitCells(media().width ?? media().preview?.width, media().height ?? media().preview?.height, area().cols, area().rows)
  const still = (): string | Buffer | undefined => {
    if (!isVideo() && file()?.done) return file()!.path
    const p = preview()
    if (p?.done && p.path) return p.path
    return media().minithumbnail ? Buffer.from(media().minithumbnail!, "base64") : undefined
  }
  const playable = () => (isVideo() && file()?.done ? file()!.path : undefined)
  const progress = () => {
    const f = file()
    if (f?.done) return undefined
    const total = f?.size || media().file.size
    const pct = total ? Math.min(99, Math.floor(((f?.downloaded ?? 0) * 100) / total)) : 0
    return `Downloading… ${pct}% of ${fileSize(total)}`
  }

  /** Seek bar: click anywhere on it to jump there. */
  const barWidth = () => Math.max(10, Math.min(40, props.width - 62))
  let bar: { screenX: number } | undefined
  const played = () => (length() ? Math.round((time() / length()) * barWidth()) : 0)
  const k = (c: CommandName) => (props.keys[c][0] ? formatKey(props.keys[c][0]) : "")
  const hints = () =>
    [
      items().length > 1 && `${k("viewer.prev")}/${k("viewer.next")} previous/next`,
      isVideo() && !loops() && `${k("viewer.play")} play/pause`,
      isVideo() && !loops() && `${k("viewer.back")}/${k("viewer.forward")} seek`,
      isVideo() && !loops() && `${k("viewer.mute")} sound`,
      !isVideo() && `${k("viewer.copy")} copy image`,
      `${k("viewer.show")} show in chat`,
      `${k("viewer.external")} open in app`,
      `${k("viewer.save")} save`,
    ]
      .filter(Boolean)
      .join(" · ")

  const Button = (p: { label: string; onClick: () => void; disabled?: boolean }) => (
    <text fg={p.disabled ? theme().faint : theme().accent} flexShrink={0} onMouseDown={() => !p.disabled && p.onClick()}>
      {p.label}
    </text>
  )

  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme().text} wrapMode="none">
          <b>{ellipsize(`${displayName(tg, item().message.sender)} · ${clock(item().message.date)}`, Math.max(1, props.width - 19))}</b>
        </text>
        <Button label="Show in chat" onClick={() => props.onShow(item())} />
        <text fg={theme().muted} onMouseUp={props.onClose}>
          esc
        </text>
      </box>
      <box height={area().rows} alignItems="center" justifyContent="center">
        <Switch
          fallback={
            <box width={box().cols} height={box().rows} backgroundColor={theme().surface} alignItems="center" justifyContent="center">
              <text fg={theme().muted}>{progress() ?? ""}</text>
            </box>
          }
        >
          <Match when={playable()}>
            {(path: () => string) => (
              <video
                ref={(v: VideoRenderable) => (video = v)}
                source={path()}
                autoplay
                loop={loops()}
                audio={!loops()}
                muted={muted() || loops()}
                fit="fit"
                width={box().cols}
                height={box().rows}
                onReady={(m: { duration: number }) => setLength(m.duration)}
                onTimeUpdate={(t: number) => setTime(t)}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnd={() => setPlaying(false)}
                onMouseDown={toggle}
              />
            )}
          </Match>
          <Match when={still()}>{(src: () => string | Buffer) => <image source={src()} onMouseDown={e => { if (e.button === 2) copyPhoto() }} fit="fit" width={box().cols} height={box().rows} />}</Match>
        </Switch>
      </box>

      <box flexDirection="row" gap={2} justifyContent="space-between">
        <box flexDirection="row" gap={1} flexShrink={0}>
          <Button label="‹" onClick={() => go(-1)} disabled={index() === 0} />
          <text fg={theme().muted}>{`${index() + 1} of ${items().length}`}</text>
          <Button label="›" onClick={() => go(1)} disabled={index() >= items().length - 1} />
        </box>
        <Show when={isVideo() && !loops() && !progress()} fallback={<text fg={theme().muted}>{progress() ?? (media().file.size ? fileSize(media().file.size) : "")}</text>}>
          <box flexDirection="row" gap={1} flexShrink={0}>
            <Button label={playing() ? "⏸" : "▶"} onClick={toggle} />
            <text fg={theme().muted}>{duration(time())}</text>
            <text
              ref={(el: { screenX: number }) => (bar = el)}
              flexShrink={0}
              onMouseDown={(e: { x: number }) => {
                if (bar && length()) video?.seek(((e.x - bar.screenX) / barWidth()) * length())
              }}
            >
              <span style={{ fg: theme().accent }}>{"━".repeat(played())}</span>
              <span style={{ fg: theme().faint }}>{"─".repeat(Math.max(0, barWidth() - played()))}</span>
            </text>
            <text fg={theme().muted}>{duration(length())}</text>
            <Button label={muted() ? "Sound off" : "Sound on"} onClick={() => setMuted((m) => !m)} />
          </box>
        </Show>
        <box flexDirection="row" gap={2} flexShrink={0}>
          <Button label="Open in app" onClick={() => props.onExternal(item())} />
          <Button label="Save" onClick={() => props.onSave(item())} />
        </box>
      </box>

      <Show when={caption()}>{(t: () => FormattedText) => <RichText text={t()} />}</Show>
      <text fg={theme().faint} wrapMode="none">
        {ellipsize(hints(), props.width)}
      </text>
    </box>
  )
}

