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

export function messageBody(m: Message): string {
  const c = m.content
  if (c.kind === "text") return c.text.text
  return c.caption?.text ? `[${c.label}] ${c.caption.text}` : `[${c.label}]`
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
