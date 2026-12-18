import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js"
import type { TelegramState } from "../state/reducer"
import { mediaLabel } from "../state/selectors"
import type { FileInfo, Media, Message, MessageId, Sticker } from "../telegram/types"
import { duration, ellipsize, fileSize } from "./format"
import { useTheme } from "./theme"

/** What media needs from the message list. */
export interface MediaContext {
  tg: TelegramState
  /** Draw pictures in the terminal (`media.images = "inline"`); otherwise everything is a card. */
  images: boolean
  revealed: (id: MessageId) => boolean
  onReveal: (id: MessageId) => void
  /** Open the file with the system's viewer or player, downloading it first. */
  onOpen: (m: Message, media: Media) => void
  onCancel: (fileId: number) => void
  onMenu: (m: Message, x: number, y: number) => void
  onNeedFile: (fileId: number, priority?: number) => void
}

/** GIFs up to this size download by themselves and loop inline (Q17: other video waits for a click). */
const GIF_AUTOPLAY_BYTES = 8 * 1024 * 1024
/** Background download priorities: previews on screen first, then GIFs. Avatars use 1. */
const PREVIEW_PRIORITY = 8
const GIF_PRIORITY = 4

/** Picture size in cells for a w×h pixel image: cells are about twice as tall as wide. */
export function pictureCells(w: number | undefined, h: number | undefined, maxCols: number, maxRows = 16): { cols: number; rows: number } {
  const limit = Math.max(8, Math.min(maxCols, 48))
  if (!w || !h) return { cols: Math.min(limit, 32), rows: 8 }
  let cols = limit
  let rows = Math.round((cols * h) / w / 2)
  if (rows > maxRows) {
    rows = maxRows
    cols = Math.max(8, Math.min(limit, Math.round((rows * 2 * w) / h)))
  }
  return { cols, rows: Math.max(3, rows) }
}

const percent = (f: FileInfo | undefined, size: number) => {
  const total = f?.size || size
  return total ? Math.min(99, Math.floor(((f?.downloaded ?? 0) * 100) / total)) : 0
}

/** "↓ 45% of 2.3 MB" while downloading, else what the card normally says. */
function progressOr(f: FileInfo | undefined, size: number, otherwise: string): string {
  return f?.downloading ? `↓ ${percent(f, size)}% of ${fileSize(f.size || size)} · click to cancel` : otherwise
}

function useClick(ctx: MediaContext, m: Message, media: Media) {
  const hidden = () => !!media.spoiler && !ctx.revealed(m.id)
  return (e: { button: number; x: number; y: number; stopPropagation: () => void }) => {
    e.stopPropagation()
    if (e.button === 2) return ctx.onMenu(m, e.x, e.y)
    if (e.button !== 0) return
    if (hidden()) return ctx.onReveal(m.id)
    if (ctx.tg.files[media.file.id]?.downloading) return ctx.onCancel(media.file.id)
    ctx.onOpen(m, media)
  }
}

/** A photo, video, GIF or round video message drawn in the terminal. `size` overrides the natural size (album tiles). */
function Picture(props: { ctx: MediaContext; message: Message; media: Media; width: number; size?: { cols: number; rows: number } }) {
  const theme = useTheme()
  const media = () => props.media
  const hidden = () => !!media().spoiler && !props.ctx.revealed(props.message.id)
  const size = () =>
    props.size ?? (media().kind === "videoNote" ? { cols: Math.min(props.width, 24), rows: 12 } : pictureCells(media().width ?? media().preview?.width, media().height ?? media().preview?.height, props.width))
  const full = () => props.ctx.tg.files[media().file.id]
  const preview = () => (media().preview ? props.ctx.tg.files[media().preview!.file.id] : undefined)
  const gifInline = () => media().kind === "animation" && !hidden() && media().file.size <= GIF_AUTOPLAY_BYTES
  createEffect(() => {
    if (hidden()) return
    const p = media().preview
    if (p) props.ctx.onNeedFile(p.file.id, PREVIEW_PRIORITY)
    if (gifInline()) props.ctx.onNeedFile(media().file.id, GIF_PRIORITY)
  })
  const gif = () => (gifInline() && full()?.done ? full()!.path : undefined)
  const source = (): string | Buffer | undefined => {
    if (hidden()) return undefined
    const p = preview()
    if (p?.done && p.path) return p.path
    return media().minithumbnail ? Buffer.from(media().minithumbnail!, "base64") : undefined
  }
  const meta = () => {
    const m = media()
    const f = full()
    if (hidden()) return undefined
    if (m.kind === "video") return progressOr(f, m.file.size, `▶ ${duration(m.duration ?? 0)} · ${fileSize(m.file.size)}`)
    if (m.kind === "videoNote") return progressOr(f, m.file.size, `▶ ${duration(m.duration ?? 0)}`)
    if (m.kind === "animation" && !gif()) return progressOr(f, m.file.size, "GIF")
    return f?.downloading ? progressOr(f, m.file.size, "") : undefined
  }
  const label = () => (hidden() ? "Spoiler · click to show" : mediaLabel(media()))
  return (
    <box flexDirection="column" flexShrink={0} width={size().cols} onMouseDown={useClick(props.ctx, props.message, media())}>
      <Switch
        fallback={
          <box width={size().cols} height={size().rows} backgroundColor={theme().surfaceHigh} alignItems="center" justifyContent="center">
            <text fg={theme().muted}>{ellipsize(label(), size().cols - 2)}</text>
          </box>
        }
      >
        <Match when={gif()}>{(path: () => string) => <video source={path()} autoplay loop muted maxFps={15} fit="cover" width={size().cols} height={size().rows} />}</Match>
        <Match when={source()}>{(src: () => string | Buffer) => <image source={src()} fit="cover" width={size().cols} height={size().rows} />}</Match>
      </Switch>
      <Show when={meta()}>
        <text fg={theme().muted} wrapMode="none">
          {ellipsize(meta()!, Math.max(props.width, size().cols))}
        </text>
      </Show>
    </box>
  )
}

const cardIcon = (m: Media): string => {
  if (m.kind === "voice" || m.kind === "video" || m.kind === "videoNote" || m.kind === "animation") return "▶"
  if (m.kind === "audio") return "♪"
  if (m.kind === "photo") return "IMG"
  const ext = (m.fileName ?? "").split(".").at(-1)
  return ext && ext !== m.fileName && ext.length <= 4 ? ext.toUpperCase() : "FILE"
}

/** Files, songs and voice messages (and all media when pictures are off): an icon, the name, size or progress. */
function Card(props: { ctx: MediaContext; message: Message; media: Media; width: number }) {
  const theme = useTheme()
  const m = () => props.media
  const f = () => props.ctx.tg.files[m().file.id]
  const title = () => (m().kind === "voice" ? "Voice message" : mediaLabel(m()))
  const meta = () => {
    const parts = [m().duration ? duration(m().duration!) : "", m().file.size ? fileSize(m().file.size) : ""].filter(Boolean)
    return progressOr(f(), m().file.size, parts.join(" · "))
  }
  const room = () => Math.max(8, props.width - 8)
  return (
    <box flexDirection="row" gap={1} flexShrink={0} onMouseDown={useClick(props.ctx, props.message, m())}>
      <box width={6} height={2} flexShrink={0} backgroundColor={theme().accent} alignItems="center" justifyContent="center">
        <text fg={theme().selectedText}>
          <b>{cardIcon(m())}</b>
        </text>
      </box>
      <box flexDirection="column" minWidth={0}>
        <text fg={theme().text} wrapMode="none">
          {ellipsize(title(), room())}
        </text>
        <text fg={theme().muted} wrapMode="none">
          {ellipsize(meta() || "click to open", room())}
        </text>
      </box>
    </box>
  )
}

const drawn = (ctx: MediaContext, m: Media) => ctx.images && (m.kind === "photo" || m.kind === "video" || m.kind === "animation" || m.kind === "videoNote")

/** One message's media. */
export function MediaView(props: { ctx: MediaContext; message: Message; media: Media; width: number }) {
  return (
    <Show when={drawn(props.ctx, props.media)} fallback={<Card {...props} />}>
      <Picture {...props} />
    </Show>
  )
}

/**
 * An album: pictures in rows of up to three equal tiles (two in narrow windows), files and
 * songs as a list of cards. Each item opens, cancels or gets its own menu.
 */
export function AlbumView(props: { ctx: MediaContext; messages: Message[]; width: number }) {
  const items = () => props.messages.flatMap((m) => (m.content.kind === "media" ? [{ m, media: m.content.media }] : []))
  const pictures = () => items().filter((i) => drawn(props.ctx, i.media))
  const cards = () => items().filter((i) => !drawn(props.ctx, i.media))
  const perRow = () => Math.max(1, Math.min(pictures().length, props.width < 40 ? 2 : 3))
  const rows = () => {
    const out: (typeof pictures extends () => infer T ? T : never)[] = []
    for (let k = 0; k < pictures().length; k += perRow()) out.push(pictures().slice(k, k + perRow()))
    return out
  }
  const tile = () => {
    const cols = Math.floor((Math.min(props.width, 60) - (perRow() - 1)) / perRow())
    return { cols, rows: Math.max(4, Math.round(cols * 0.4)) }
  }
  return (
    <box flexDirection="column" gap={pictures().length && cards().length ? 1 : 0} flexShrink={0}>
      <For each={rows()}>
        {(row) => (
          <box flexDirection="row" gap={1}>
            <For each={row}>{(i) => <Picture ctx={props.ctx} message={i.m} media={i.media} width={tile().cols} size={tile()} />}</For>
          </box>
        )}
      </For>
      <For each={cards()}>{(i) => <Card ctx={props.ctx} message={i.m} media={i.media} width={props.width} />}</For>
    </box>
  )
}

/** Stickers are drawn this size (they're mostly 512 × 512), keeping their shape. */
export const STICKER = { cols: 16, rows: 8 } as const

/**
 * A sticker: the WebP itself, or the still thumbnail of an animated or video sticker (the
 * terminal can't play TGS or WebM). The emoji shows while it downloads, and instead of it
 * when pictures are off or there's nothing to draw.
 */
export function StickerView(props: { ctx: MediaContext; emoji: string; sticker?: Sticker }) {
  const theme = useTheme()
  /** The file to draw: the sticker if it's a WebP, else its thumbnail. */
  const drawable = () => {
    const s = props.sticker
    if (!props.ctx.images || !s) return undefined
    return s.format === "webp" ? s.file.id : s.thumbnail?.file.id
  }
  createEffect(() => {
    const id = drawable()
    if (id !== undefined) props.ctx.onNeedFile(id, PREVIEW_PRIORITY)
  })
  const [failed, setFailed] = createSignal<string>()
  const path = () => {
    const id = drawable()
    const f = id === undefined ? undefined : props.ctx.tg.files[id]
    return f?.done && f.path !== failed() ? f.path : undefined
  }
  return (
    <Show
      when={drawable() !== undefined}
      fallback={
        <text>
          <span>{props.emoji + "  "}</span>
          <span style={{ fg: theme().faint }}>Sticker</span>
        </text>
      }
    >
      <box width={STICKER.cols} height={STICKER.rows} flexShrink={0} alignItems="center" justifyContent="center">
        <Show when={path()} fallback={<text>{props.emoji}</text>}>
          {(p: () => string) => <image source={p()} onError={() => setFailed(p())} fit="fit" width={STICKER.cols} height={STICKER.rows} />}
        </Show>
      </box>
    </Show>
  )
}
