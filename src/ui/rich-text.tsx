import { parseColor, StyledText, SyntaxStyle, TextAttributes, type TextChunk, type TextRenderable } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createContext, createEffect, createMemo, For, Match, onCleanup, Show, Switch, useContext } from "solid-js"
import type { Syntax } from "../syntax/syntax"
import { spoilerMask, splitBlocks } from "../telegram/text"
import type { FormattedText, TextEntity } from "../telegram/types"
import { barBorder } from "./borders"
import { useTheme, type Theme } from "./theme"

const attr: Partial<Record<TextEntity["type"]["kind"], number>> = {
  bold: TextAttributes.BOLD,
  italic: TextAttributes.ITALIC,
  underline: TextAttributes.UNDERLINE,
  strikethrough: TextAttributes.STRIKETHROUGH,
}

/** The URL a link entity points to, if any. */
function linkOf(type: TextEntity["type"], text: string): string | undefined {
  switch (type.kind) {
    case "textUrl":
      return type.url
    case "url":
      return /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
    case "email":
      return `mailto:${text}`
    case "phone":
      return `tel:${text.replace(/[^\d+]/g, "")}`
    default:
      return undefined
  }
}

/** A styled piece plus what a click on it does: open `link`, or copy `code` (the whole code span). */
export type RichChunk = TextChunk & { code?: string; hiddenUrl?: boolean }

/** What clicks inside message text do. Provided by the app; inert by default (e.g. in tests of parts). */
export interface RichTextActions {
  /** `hidden`: the link's text isn't its address ([text](url)), so ask before opening. */
  openLink: (url: string, hidden: boolean) => void
  copyCode: (code: string) => void
}
export const RichTextActionsContext = createContext<RichTextActions>({ openLink: () => {}, copyCode: () => {} })

/** The chunk at a display-column offset (newlines count one column, as in OpenTUI's lineInfo). */
export function chunkAt(chunks: RichChunk[], offset: number): RichChunk | undefined {
  let at = 0
  for (const c of chunks) {
    const w = Bun.stringWidth(c.text) + (c.text.match(/\n/g)?.length ?? 0)
    if (offset < at + w) return c
    at += w
  }
  return undefined
}

/** Display-column offset of screen cell (x, y) inside a text renderable, if it's on a character. */
export function offsetAt(el: TextRenderable, x: number, y: number): number | undefined {
  const info = el.lineInfo
  const row = y - el.screenY
  const col = x - el.screenX
  if (row < 0 || row >= info.lineStartCols.length || col < 0 || col >= (info.lineWidthCols[row] ?? 0)) return undefined
  return info.lineStartCols[row]! + col
}

const linkish = new Set(["url", "textUrl", "email", "phone", "mention", "mentionName", "hashtag"])

/**
 * TDLib entities → styled chunks. Entities may nest and overlap, so the text is cut at
 * every entity edge and each piece gets the combined style. Links become OSC 8 hyperlinks
 * (Ctrl/Cmd-click in the terminal). Spoilers stay masked until `reveal`.
 */
export function toChunks(ft: FormattedText, theme: Theme, reveal = false): RichChunk[] {
  const inline = ft.entities.filter((e) => e.type.kind !== "pre" && e.type.kind !== "blockquote" && e.length > 0)
  const cuts = new Set([0, ft.text.length])
  for (const e of inline) cuts.add(e.offset).add(Math.min(ft.text.length, e.offset + e.length))
  const points = [...cuts].sort((a, b) => a - b)
  const chunks: RichChunk[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    let text = ft.text.slice(a, b)
    const active = inline.filter((e) => e.offset <= a && e.offset + e.length >= b)
    const chunk: RichChunk = { __isChunk: true, text }
    let attributes = 0
    for (const e of active) {
      attributes |= attr[e.type.kind] ?? 0
      if (e.type.kind === "code") {
        chunk.fg = parseColor(theme.code)
        chunk.code = ft.text.slice(e.offset, e.offset + e.length)
      }
      if (linkish.has(e.type.kind)) {
        chunk.fg = parseColor(theme.link)
        const whole = ft.text.slice(e.offset, e.offset + e.length)
        const url = linkOf(e.type, whole)
        if (url) {
          chunk.link = { url }
          if (e.type.kind === "textUrl" && whole.trim() !== url && whole.trim() !== url.replace(/^https?:\/\//, "").replace(/\/$/, "")) chunk.hiddenUrl = true
          attributes |= TextAttributes.UNDERLINE
        }
      }
    }
    if (!reveal && active.some((e) => e.type.kind === "spoiler")) {
      text = spoilerMask(text)
      chunk.fg = parseColor(theme.spoiler)
      delete chunk.link
      delete chunk.code
      attributes = 0
    }
    chunk.text = text
    if (attributes) chunk.attributes = attributes
    chunks.push(chunk)
  }
  return chunks
}

export const hasSpoilers = (ft: FormattedText) => ft.entities.some((e) => e.type.kind === "spoiler")

/** Was this click the end of a text selection (drag)? Then it selects, it doesn't activate. */
function useSelecting() {
  const renderer = useRenderer()
  return () => !!renderer.getSelection()?.getSelectedText()
}

function Paragraph(props: { text: FormattedText; reveal: boolean }) {
  const theme = useTheme()
  const actions = useContext(RichTextActionsContext)
  const selecting = useSelecting()
  const chunks = createMemo(() => toChunks(props.text, theme(), props.reveal))
  const content = createMemo(() => new StyledText(chunks()))
  // Solid's <text> takes children, not StyledText, so the styled content is set on the renderable.
  let node: TextRenderable | undefined
  createEffect(() => {
    if (node) node.content = content()
  })
  return (
    <text
      ref={(el: TextRenderable) => {
        node = el
        el.content = content()
      }}
      fg={theme().text}
      wrapMode="word"
      // Left click: links open, code is copied.
      onMouseUp={(e) => {
        if (e.button !== 0 || !node || selecting()) return
        const offset = offsetAt(node, e.x, e.y)
        const hit = offset === undefined ? undefined : chunkAt(chunks(), offset)
        if (hit?.link) actions.openLink(hit.link.url, !!hit.hiddenUrl)
        else if (hit?.code) actions.copyCode(hit.code)
        else return
        e.stopPropagation()
      }}
    />
  )
}

/** Language tag → highlighting. Absent (e.g. in tests of parts), code blocks stay plain. */
export const SyntaxContext = createContext<Syntax>()

function HighlightedCode(props: { source: string; filetype: string }) {
  const theme = useTheme()
  const renderer = useRenderer()
  const style = createMemo(() => {
    const t = theme()
    // Base capture groups; OpenTUI falls back from e.g. `keyword.function` to `keyword`.
    const s = SyntaxStyle.fromStyles({
      default: { fg: t.text }, keyword: { fg: t.accent, bold: true },
      string: { fg: t.success }, "string.escape": { fg: t.warning }, "string.special": { fg: t.warning },
      "string.regexp": { fg: t.warning }, character: { fg: t.success },
      comment: { fg: t.muted, italic: true },
      function: { fg: t.link }, constructor: { fg: t.code }, type: { fg: t.code }, module: { fg: t.code },
      number: { fg: t.warning }, boolean: { fg: t.warning }, constant: { fg: t.code },
      variable: { fg: t.text }, "variable.builtin": { fg: t.warning },
      "variable.member": { fg: t.link }, "variable.parameter": { fg: t.text, italic: true },
      operator: { fg: t.accent }, punctuation: { fg: t.muted }, property: { fg: t.link }, label: { fg: t.accent },
      tag: { fg: t.accent }, "tag.attribute": { fg: t.link }, attribute: { fg: t.warning },
      "diff.plus": { fg: t.success }, "diff.minus": { fg: t.error }, "diff.delta": { fg: t.warning },
      "markup.heading": { fg: t.accent, bold: true }, "markup.strong": { fg: t.text, bold: true },
      "markup.italic": { fg: t.text, italic: true }, "markup.raw": { fg: t.code },
      "markup.link": { fg: t.link, underline: true },
    }, renderer.nativeScene)
    onCleanup(() => s.destroy())
    return s
  })
  return <code content={props.source} filetype={props.filetype} syntaxStyle={style()} fg={theme().text} wrapMode="char" conceal={false} drawUnstyledText />
}

function CodeBlock(props: { source: string; language?: string }) {
  const theme = useTheme()
  const syntax = useContext(SyntaxContext)
  // Extended mode fetches a missing grammar the first time a block needs it; plain code until then.
  createEffect(() => syntax?.request(props.language))
  const filetype = createMemo(() => syntax?.filetype(props.language))
  return (
    <Show when={filetype()} fallback={<text fg={theme().code} wrapMode="char">{props.source}</text>}>
      {(ft: () => string) => <HighlightedCode source={props.source} filetype={ft()} />}
    </Show>
  )
}

/** A message's text: paragraphs, code blocks (own background) and quotes (accent bar). */
export function RichText(props: { text: FormattedText; reveal?: boolean }) {
  const theme = useTheme()
  const actions = useContext(RichTextActionsContext)
  const selecting = useSelecting()
  const blocks = createMemo(() => splitBlocks(props.text))
  return (
    <box flexDirection="column" flexShrink={1} minWidth={0}>
      <For each={blocks()}>
        {(block) => (
          <Switch fallback={<Paragraph text={block.text} reveal={!!props.reveal} />}>
            <Match when={block.kind === "pre"}>
              <box
                backgroundColor={theme().codeBg}
                paddingLeft={1}
                paddingRight={1}
                // Left click anywhere on a code block copies all of it.
                onMouseUp={(e) => {
                  if (e.button !== 0 || selecting()) return
                  e.stopPropagation()
                  actions.copyCode(block.text.text)
                }}
              >
                <CodeBlock source={block.text.text} language={block.kind === "pre" ? block.language : undefined} />
              </box>
            </Match>
            <Match when={block.kind === "quote"}>
              <box border={["left"]} customBorderChars={barBorder} borderColor={theme().accent} paddingLeft={1}>
                <Paragraph text={block.text} reveal={!!props.reveal} />
              </box>
            </Match>
          </Switch>
        )}
      </For>
    </box>
  )
}
