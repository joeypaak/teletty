import { expect, test } from "bun:test"
import { TextAttributes } from "@opentui/core"
import { plainText, sliceText, splitBlocks, spoilerMask } from "../src/telegram/text"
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