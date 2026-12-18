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

const markers: [string, TextEntity["type"]][] = [
  ["**", { kind: "bold" }],
  ["__", { kind: "italic" }],
  ["~~", { kind: "strikethrough" }],
  ["||", { kind: "spoiler" }],
]

/**
 * Telegram Desktop-style markdown → FormattedText: **bold**, __italic__, ~~strike~~,
 * ||spoiler||, `code`, ```pre```, [text](url). Unclosed markers stay literal.
 * The real backend uses TDLib's parseMarkdown; this one serves the demo backend.
 */
export function parseMarkdown(src: string): FormattedText {
  let text = ""
  const entities: TextEntity[] = []
  let i = 0
  outer: while (i < src.length) {
    if (src.startsWith("```", i)) {
      const end = src.indexOf("```", i + 3)
      if (end > i) {
        let body = src.slice(i + 3, end)
        const nl = body.indexOf("\n")
        let language: string | undefined
        if (nl > 0 && /^[\w+-]+$/.test(body.slice(0, nl))) {
          language = body.slice(0, nl)
          body = body.slice(nl + 1)
        }
        body = body.replace(/^\n/, "").replace(/\n$/, "")
        entities.push({ offset: text.length, length: body.length, type: language ? { kind: "pre", language } : { kind: "pre" } })
        text += body
        i = end + 3
        continue
      }
    }
    if (src[i] === "`") {
      const end = src.indexOf("`", i + 1)
      if (end > i + 1) {
        const body = src.slice(i + 1, end)
        entities.push({ offset: text.length, length: body.length, type: { kind: "code" } })
        text += body
        i = end + 1
        continue
      }
    }
    if (src[i] === "[") {
      const m = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(src.slice(i))
      if (m) {
        const inner = parseMarkdown(m[1]!)
        for (const e of inner.entities) entities.push({ ...e, offset: e.offset + text.length })
        entities.push({ offset: text.length, length: inner.text.length, type: { kind: "textUrl", url: m[2]! } })
        text += inner.text
        i += m[0].length
        continue
      }
    }
    for (const [mark, type] of markers) {
      if (!src.startsWith(mark, i)) continue
      const end = src.indexOf(mark, i + mark.length)
      if (end > i + mark.length) {
        const inner = parseMarkdown(src.slice(i + mark.length, end))
        for (const e of inner.entities) entities.push({ ...e, offset: e.offset + text.length })
        entities.push({ offset: text.length, length: inner.text.length, type })
        text += inner.text
        i = end + mark.length
        continue outer
      }
    }
    text += src[i]
    i++
  }
  return { text, entities: entities.sort((a, b) => a.offset - b.offset || b.length - a.length) }
}

/** Join same-kind entities that touch (TDLib splits bold around nested italic, for example). */
export function mergeAdjacent(ft: FormattedText): FormattedText {
  const sorted = [...ft.entities].sort((a, b) => a.offset - b.offset)
  const out: TextEntity[] = []
  for (const e of sorted) {
    const prev = out.findLast((p) => JSON.stringify(p.type) === JSON.stringify(e.type) && p.offset + p.length === e.offset)
    if (prev) prev.length += e.length
    else out.push({ ...e })
  }
  return { text: ft.text, entities: out }
}

/** FormattedText → the markdown `parseMarkdown` reads, for editing a sent message. */
export function toMarkdown(input: FormattedText): string {
  const ft = mergeAdjacent(input)
  const open = new Map<number, string[]>()
  const close = new Map<number, string[]>()
  const add = (m: Map<number, string[]>, at: number, s: string, front: boolean) => {
    const list = m.get(at) ?? []
    if (front) list.unshift(s)
    else list.push(s)
    m.set(at, list)
  }
  // Longer (outer) entities open first and close last.
  const sorted = [...ft.entities].sort((a, b) => a.offset - b.offset || b.length - a.length)
  for (const e of sorted) {
    const end = e.offset + e.length
    const t = e.type
    const pair =
      t.kind === "bold" ? ["**", "**"]
      : t.kind === "italic" ? ["__", "__"]
      : t.kind === "strikethrough" ? ["~~", "~~"]
      : t.kind === "spoiler" ? ["||", "||"]
      : t.kind === "code" ? ["`", "`"]
      : t.kind === "pre" ? [`\`\`\`${t.language ?? ""}\n`, "\n```"]
      : t.kind === "textUrl" ? ["[", `](${t.url})`]
      : undefined
    if (!pair) continue
    add(open, e.offset, pair[0]!, false)
    add(close, end, pair[1]!, true)
  }
  let out = ""
  for (let i = 0; i <= ft.text.length; i++) {
    out += (close.get(i) ?? []).join("") + (open.get(i) ?? []).join("")
    if (i < ft.text.length) out += ft.text[i]
  }
  return out
}

/**
 * Mark bare URLs (`https://…`, `example.com/path`) as url entities where no other entity
 * covers them, as TDLib does for sent messages. Used by the demo backend; a rough match.
 */
export function detectUrls(ft: FormattedText): FormattedText {
  const re = /\b(?:https?:\/\/[^\s<>]+|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s<>]*)?)/gi
  const found: TextEntity[] = []
  for (const m of ft.text.matchAll(re)) {
    const text = m[0].replace(/[.,!?;:)\]]+$/, "")
    const offset = m.index!
    const covered = ft.entities.some((e) => offset < e.offset + e.length && e.offset < offset + text.length)
    if (!covered) found.push({ offset, length: text.length, type: { kind: "url" } })
  }
  return found.length ? { text: ft.text, entities: [...ft.entities, ...found].sort((a, b) => a.offset - b.offset) } : ft
}

/** URLs in the text, in order: link entities and bare URLs. */
export function links(ft: FormattedText): string[] {
  const out: string[] = []
  for (const e of [...ft.entities].sort((a, b) => a.offset - b.offset)) {
    if (e.type.kind === "textUrl") out.push(e.type.url)
    else if (e.type.kind === "url") {
      const s = ft.text.slice(e.offset, e.offset + e.length)
      out.push(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`)
    }
  }
  return out
}
