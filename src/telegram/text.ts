/**
 * Pure helpers over FormattedText (offsets are UTF-16 code units, like JS strings).
 * The UI turns the result into styled terminal text (src/ui/rich-text.tsx).
 */
import type { FormattedText, TextEntity } from "./types"

/** The part of `ft` in [start, end), with entities clipped and re-based. */
export function sliceText(ft: FormattedText, start: number, end: number): FormattedText {
  const entities: TextEntity[] = []
  for (const e of ft.entities) {
    const a = Math.max(start, e.offset)
    const b = Math.min(end, e.offset + e.length)
    if (b > a) entities.push({ ...e, offset: a - start, length: b - a })
  }
  return { text: ft.text.slice(start, end), entities }
}

export type TextBlock = { kind: "text"; text: FormattedText } | { kind: "pre"; text: FormattedText; language?: string } | { kind: "quote"; text: FormattedText }

/** Drop newlines at the edges of a block (Telegram puts them around code blocks and quotes). */
function trimLines(ft: FormattedText): FormattedText {
  let start = 0
  let end = ft.text.length
  while (start < end && ft.text[start] === "\n") start++
  while (end > start && ft.text[end - 1] === "\n") end--
  return sliceText(ft, start, end)
}

/** Split text into paragraphs, code blocks and quotes, which render as separate boxes. */
export function splitBlocks(ft: FormattedText): TextBlock[] {
  const blocks = ft.entities
    .filter((e) => e.type.kind === "pre" || e.type.kind === "blockquote")
    .sort((a, b) => a.offset - b.offset)
  const out: TextBlock[] = []
  const pushText = (a: number, b: number) => {
    const t = trimLines(sliceText(ft, a, b))
    if (t.text) out.push({ kind: "text", text: t })
  }
  let at = 0
  for (const e of blocks) {
    if (e.offset < at) continue // overlapping blocks: keep the first
    pushText(at, e.offset)
    const inner = trimLines(sliceText(ft, e.offset, e.offset + e.length))
    if (e.type.kind === "pre") out.push(e.type.language ? { kind: "pre", text: inner, language: e.type.language } : { kind: "pre", text: inner })
    else out.push({ kind: "quote", text: inner })
    at = e.offset + e.length
  }
  pushText(at, ft.text.length)
  return out.length ? out : [{ kind: "text", text: { text: "", entities: [] } }]
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

/** Hide text the way a spoiler does: same width, so wrapping doesn't jump when revealed. */
export function spoilerMask(s: string): string {
  let out = ""
  for (const { segment } of graphemes.segment(s)) out += /\s/.test(segment) ? segment : "░".repeat(Math.max(1, Bun.stringWidth(segment)))
  return out
}

/** Plain text with spoilers masked, for previews and notifications. */
export function plainText(ft: FormattedText): string {
  const spoilers = ft.entities.filter((e) => e.type.kind === "spoiler").sort((a, b) => a.offset - b.offset)
  let out = ""
  let at = 0
  for (const e of spoilers) {
    if (e.offset < at) continue
    out += ft.text.slice(at, e.offset) + spoilerMask(ft.text.slice(e.offset, e.offset + e.length))
    at = e.offset + e.length
  }
  return out + ft.text.slice(at)
}
