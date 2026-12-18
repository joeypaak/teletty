import type { Chat, Message } from "../telegram/types"

const pad = (n: number) => String(n).padStart(2, "0")

/** "14:05" */
export function clock(unix: number): string {
  const d = new Date(unix * 1000)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Chat-list timestamp: time today, weekday this week, otherwise a short date. */
export function listTime(unix: number, now = Date.now()): string {
  const d = new Date(unix * 1000)
  const today = new Date(now)
  if (d.toDateString() === today.toDateString()) return clock(unix)
  const days = (now - d.getTime()) / 86_400_000
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" })
  return d.toLocaleDateString([], { day: "numeric", month: "short" })
}

export function chatSubtitle(chat: Chat): string {
  switch (chat.kind) {
    case "private":
      return "private chat"
    case "secret":
      return "secret chat"
    case "group":
    case "supergroup":
      return "group"
    case "channel":
      return "channel"
  }
}
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/**
 * Telegram can omit VS16 on text-default symbols, including parts of joined
 * emoji. Request emoji presentation only for display; keep the wire value for taps.
 */
export function reactionGlyph(emoji: string): string {
  return emoji.replace(/(?:⚡|(?!\p{Emoji_Presentation}|\p{Emoji_Component})\p{Emoji})(?!\uFE0F|\p{Emoji_Modifier})/gu, "$&\uFE0F")
}

/** Cut `s` to at most `width` terminal cells, ending with "…" when shortened. Emoji-aware. */
export function ellipsize(s: string, width: number): string {
  if (width <= 0) return ""
  if (Bun.stringWidth(s) <= width) return s
  let out = ""
  let used = 0
  for (const { segment } of graphemes.segment(s)) {
    const w = Bun.stringWidth(segment)
    if (used + w > width - 1) break
    out += segment
    used += w
  }
  return out + "…"
}

/** "2.3 MB", "640 KB", "12 B". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB", "TB"]
  let n = bytes / 1024
  let u = 0
  while (n >= 1024 && u < units.length - 1) {
    n /= 1024
    u++
  }
  return `${n >= 10 || u === 0 ? Math.round(n) : n.toFixed(1)} ${units[u]}`
}

/** "0:07", "12:30", "1:02:03". */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`
}
