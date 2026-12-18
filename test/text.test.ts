import { expect, test } from "bun:test"
import { TextAttributes } from "@opentui/core"
import { detectUrls, links, mergeAdjacent, parseMarkdown, plainText, sliceText, splitBlocks, spoilerMask, toMarkdown } from "../src/telegram/text"
import type { FormattedText } from "../src/telegram/types"
import { toChunks } from "../src/ui/rich-text"
import { builtinThemes } from "../src/ui/theme"

const ft = (text: string, ...entities: [number, number, FormattedText["entities"][number]["type"]][]): FormattedText => ({
  text,
  entities: entities.map(([offset, length, type]) => ({ offset, length, type })),
})

test("slicing clips and re-bases entities", () => {
  const t = ft("hello world", [0, 7, { kind: "bold" }], [6, 5, { kind: "italic" }])
  expect(sliceText(t, 4, 9)).toEqual(ft("o wor", [0, 3, { kind: "bold" }], [2, 3, { kind: "italic" }]))
})

test("code blocks and quotes split out of the text, without their edge newlines", () => {
  const t = ft("run:\nbun test\nthen\n> wise", [5, 9, { kind: "pre", language: "sh" }], [19, 6, { kind: "blockquote" }])
  expect(splitBlocks(t).map((b) => [b.kind, b.text.text])).toEqual([
    ["text", "run:"],
    ["pre", "bun test"],
    ["text", "then"],
    ["quote", "> wise"],
  ])
  expect(splitBlocks(ft(""))).toEqual([{ kind: "text", text: ft("") }])
})

test("spoilers keep their width but hide the text, also in previews", () => {
  expect(spoilerMask("ab c")).toBe("░░ ░")
  expect(spoilerMask("日本")).toBe("░░░░")
  expect(plainText(ft("the butler did it", [4, 6, { kind: "spoiler" }]))).toBe("the ░░░░░░ did it")
})

test("entities become styled chunks, including overlaps, emoji offsets and links", () => {
  const theme = builtinThemes.dark
  // "🚀" is two UTF-16 units, as TDLib counts offsets.
  const chunks = toChunks(ft("🚀 bold link", [3, 4, { kind: "bold" }], [3, 9, { kind: "italic" }], [8, 4, { kind: "textUrl", url: "https://x.y" }]), theme)
  expect(chunks.map((c) => c.text)).toEqual(["🚀 ", "bold", " ", "link"])
  expect(chunks[1]!.attributes).toBe(TextAttributes.BOLD | TextAttributes.ITALIC)
  expect(chunks[3]!.link).toEqual({ url: "https://x.y" })
  expect(chunks[3]!.attributes! & TextAttributes.UNDERLINE).toBeTruthy()
  expect(toChunks(ft("see example.com", [4, 11, { kind: "url" }]), theme)[1]!.link).toEqual({ url: "https://example.com" })
})

test("spoiler chunks are masked until revealed", () => {
  const t = ft("a secret", [2, 6, { kind: "spoiler" }])
  expect(toChunks(t, builtinThemes.dark).map((c) => c.text).join("")).toBe("a ░░░░░░")
  expect(toChunks(t, builtinThemes.dark, true).map((c) => c.text).join("")).toBe("a secret")
})
test("markdown: Telegram Desktop style, nested, and unclosed markers stay literal", () => {
  expect(parseMarkdown("**bold __both__** and `code`")).toEqual(
    ft("bold both and code", [0, 9, { kind: "bold" }], [5, 4, { kind: "italic" }], [14, 4, { kind: "code" }]),
  )
  expect(parseMarkdown("[site](https://x.y) ||boo||")).toEqual(ft("site boo", [0, 4, { kind: "textUrl", url: "https://x.y" }], [5, 3, { kind: "spoiler" }]))
  expect(parseMarkdown("```ts\nlet a = 1\n```")).toEqual(ft("let a = 1", [0, 9, { kind: "pre", language: "ts" }]))
  expect(parseMarkdown("2 ** 3 and a_b").text).toBe("2 ** 3 and a_b")
})

test("markdown round-trips for editing", () => {
  for (const src of ["**bold __both__** and `code`", "[site](https://x.y) ||boo|| ~~gone~~", "```ts\nlet a = 1\n```"]) {
    expect(toMarkdown(parseMarkdown(src))).toBe(src)
  }
})

test("links come from link entities and bare URLs, in order", () => {
  expect(links(ft("a b example.com", [0, 1, { kind: "textUrl", url: "https://a.b" }], [4, 11, { kind: "url" }]))).toEqual(["https://a.b", "https://example.com"])
})

test("touching pieces of the same style merge, so TDLib's split bold edits back as one", () => {
  const split = ft("bold both", [0, 5, { kind: "bold" }], [5, 4, { kind: "bold" }], [5, 4, { kind: "italic" }])
  expect(mergeAdjacent(split).entities).toEqual([
    { offset: 0, length: 9, type: { kind: "bold" } },
    { offset: 5, length: 4, type: { kind: "italic" } },
  ])
  expect(toMarkdown(split)).toBe("**bold __both__**")
})

test("bare URLs become url entities, unless something already covers them", () => {
  expect(detectUrls(ft("see example.com/a, or https://x.y/z.")).entities).toEqual([
    { offset: 4, length: 13, type: { kind: "url" } },
    { offset: 22, length: 13, type: { kind: "url" } },
  ])
  expect(detectUrls(ft("site.org", [0, 8, { kind: "code" }])).entities).toEqual([{ offset: 0, length: 8, type: { kind: "code" } }])
  expect(detectUrls(ft("version 1.2 and e.g")).entities).toEqual([])
})
