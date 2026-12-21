import { afterEach, expect, test } from "bun:test"
import { defaultConfig, parseConfig } from "../src/config/config"
import { KOREAN_2SET, layoutTable, tableKeyName } from "../src/ui/key-layouts"
import { renderApp, type Setup } from "./helpers"

let setup: Setup | undefined
afterEach(async () => {
  await setup?.dispose()
  setup = undefined
})
const raw = (s: Setup, seq: string) => s.renderer.stdin.emit("data", Buffer.from(seq))

test("the Korean 2-Set table covers all 26 letter keys", () => {
  expect(new Set(Object.values(KOREAN_2SET).filter((k) => /[a-z]/.test(k))).size).toBe(26)
  expect(KOREAN_2SET["ㅅ"]).toBe("t")
  expect(KOREAN_2SET["ㅊ"]).toBe("c")
  expect(KOREAN_2SET["ㅃ"]).toBe("q") // shifted
})

test("the table is only used for non-ASCII characters the terminal didn't identify", () => {
  const table = layoutTable(["korean"], { ф: "a" })
  expect(tableKeyName({ name: "ㅅ" }, table)).toBe("t")
  expect(tableKeyName({ name: "ф" }, table)).toBe("a")
  expect(tableKeyName({ name: "Ф" }, table)).toBe("a") // the user's map, either case
  expect(tableKeyName({ name: "ㅅ", baseCode: 116 }, table)).toBeUndefined() // the physical key wins
  expect(tableKeyName({ name: "t" }, table)).toBeUndefined() // Latin layouts match what they type
  expect(tableKeyName({ name: "escape" }, table)).toBeUndefined()
  expect(tableKeyName({ name: "ㅅ" }, layoutTable([]))).toBeUndefined()
})

test("config: [keyboard] picks built-in layouts and adds a character map", () => {
  expect(defaultConfig().keyboard).toEqual({ layouts: ["korean"], map: {} })
  const { config, warnings } = parseConfig({ keyboard: { layouts: [], map: { ф: "A", и: "b", bad: "c", ы: "ctrl+s" } } })
  expect(config.keyboard).toEqual({ layouts: [], map: { ф: "a", и: "b" } })
  expect(warnings).toEqual([
    'config: keyboard.map.bad must map one character to one key, like "ф" = "a"',
    'config: keyboard.map.ы must map one character to one key, like "ф" = "a"',
  ])
  expect(parseConfig({ keyboard: { layouts: ["klingon"] } }).warnings[0]).toContain("keyboard.layouts must be a list of: korean")
})

async function photoClub(opts: Parameters<typeof renderApp>[0] = {}) {
  const app = await renderApp({ height: 50, width: 110, ...opts })
  setup = app.setup
  await app.store.actions.selectChat(15)
  await setup.waitForFrame((f) => f.includes("Guess the colors."))
  return app
}

test("Alt+ㅅ (Korean input, no physical key reported) runs Alt+T", async () => {
  await photoClub()
  setup!.mockInput.pressKey("ㅅ", { meta: true })
  await setup!.waitForFrame((f) => f.includes("Search stickers by emoji or word"))
})

test("Ctrl+ㄹ via the kitty protocol without a physical key runs Ctrl+F", async () => {
  await photoClub({ kittyKeyboard: true })
  raw(setup!, `\x1b[${"ㄹ".codePointAt(0)};5u`)
  await setup!.waitForFrame((f) => f.includes("Search messages"))
})

test("Alt+Cyrillic with the physical key reported runs the shortcut (any layout)", async () => {
  await photoClub({ kittyKeyboard: true })
  // Alt+е on a Russian layout, on the physical T key: codepoint 1077, base layout key 116.
  raw(setup!, `\x1b[1077::116;3u`)
  await setup!.waitForFrame((f) => f.includes("Search stickers by emoji or word"))
})

test("with no layouts configured, Alt+ㅅ does nothing", async () => {
  const config = defaultConfig()
  config.keyboard.layouts = []
  await photoClub({ config })
  setup!.mockInput.pressKey("ㅅ", { meta: true })
  await Bun.sleep(80)
  await setup!.flush()
  expect(setup!.captureCharFrame()).not.toContain("Search stickers")
})