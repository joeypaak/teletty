import { afterEach, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { ExtendedGrammar } from "../src/syntax/catalog"
import { locate, renderApp, type Setup } from "./helpers"

let s: Setup
afterEach(async () => { await s?.dispose() })
async function start() {
  const app = await renderApp({ kittyKeyboard: true })
  s = app.setup
  return app
}

test("Ctrl+, opens Settings, and a plain comma still types", async () => {
  await start()
  s.mockInput.pressKey(",")
  await s.waitForFrame(f => f.includes("┃ ,"))
  s.mockInput.pressKey(",", { ctrl: true })
  await s.waitForFrame(f => f.includes("Restore defaults…"))
})

test("Ctrl+B wraps a selection and sends the entity after wide characters", async () => {
  const app = await start()
  await s.mockInput.pasteBracketedText("안녕 😀 test")
  await s.flush()
  for (let i = 0; i < 4; i++) s.mockInput.pressArrow("left", {shift:true})
  s.mockInput.pressKey("b", {ctrl:true})
  await s.waitForFrame(f => f.includes("안녕 😀 **test**"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Write a message"))
  expect(app.store.actions.activeMessages().at(-1)?.content).toEqual({
    kind:"text", text:{ text:"안녕 😀 test", entities: [{offset:6,length:4,type:{kind:"bold"}}] },
  })
})

test("formatting shortcuts insert paired markers at the cursor", async () => {
  await start()
  for (const [key, mark] of [["i","__"],["x","~~"],["p","||"],["m","`"]] as const) {
    const mods = { ctrl: true, shift: key !== "i" }
    s.mockInput.pressKey(key, mods)
    await s.mockInput.typeText("word")
    s.mockInput.pressKey(key, mods)
    await s.mockInput.typeText(" ")
    await s.waitForFrame(f => f.includes(mark+"word"+mark))
  }
  s.mockInput.pressKey("k", {ctrl:true,shift:true})
  await s.mockInput.typeText("link")
  await s.waitForFrame(f => f.includes("[link]()"))
})
test("slash filters local commands and runs Settings without sending a message", async () => {
  const app = await start()
  const before = app.store.actions.activeMessages().length
  await s.mockInput.typeText("/")
  await s.waitForFrame(f => f.includes("/help") && f.includes("/settings"))
  await s.mockInput.typeText("set")
  await s.waitForFrame(f => f.includes("/settings") && !f.includes("/help"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Restore defaults…"))
  expect(app.store.actions.activeMessages()).toHaveLength(before)
})

test("slash suggests a group bot command; choosing it allows arguments before sending", async () => {
  const app = await start()
  await app.store.actions.selectChat(16)
  await app.store.actions.selectTopic(1)
  await s.waitForFrame(f => f.includes("Check build"))
  const before = app.store.actions.activeMessages().length
  await s.mockInput.typeText("/bu")
  await s.waitForFrame(f => f.includes("/build@workshopbot"))
  const at = locate(s.captureCharFrame(), "/build@workshopbot")
  await s.mockMouse.click(at.x, at.y)
  await s.mockInput.typeText("main")
  await s.waitForFrame(f => f.includes("/build@workshopbot main"))
  expect(app.store.actions.activeMessages()).toHaveLength(before)
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Write a message"))
  expect(app.store.actions.activeMessages().at(-1)?.content).toEqual({
    kind: "text", text: { text: "/build@workshopbot main", entities: [] },
  })
})

test("Esc dismisses slash suggestions and keeps the text for a literal send", async () => {
  const app = await start()
  await s.mockInput.typeText("/help")
  await s.waitForFrame(f => f.includes("Keyboard shortcuts"))
  s.mockInput.pressEscape()
  await Bun.sleep(100)
  await s.waitForFrame(f => !f.includes("Keyboard shortcuts") && f.includes("/help"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Write a message"))
  expect(app.store.actions.activeMessages().at(-1)?.content).toEqual({ kind:"text", text:{ text:"/help", entities:[] } })
})
test.each([
  ["ts", "const result = 42", "const"],
  ["python", "import numpy as np\n\na = np.array([1, 2, 3])\nprint(a)", "import"],
  ["py", "def greet():", "def"],
  ["rust", "fn main() { let x = 42; }", "fn"],
  ["c++", "int main() { return 0; }", "return"],
  ["bash", "if [ -f foo ]; then echo hi; fi", "if"],
])("a fenced %s block highlights keywords and still copies the original code", async (language, source, token) => {
  const app = await start()
  const firstLine = source.split("\n")[0]!
  await app.store.actions.send("```" + language + "\n" + source + "\n```")
  await s.waitForFrame(f => f.includes(firstLine))
  const pos = locate(s.captureCharFrame(), firstLine, 36)
  const keyword = () => s.captureSpans().lines[pos.y]?.spans.find(span => span.text.trim() === token)
  for (let i = 0; i < 60 && !keyword(); i++) {
    await Bun.sleep(20)
    await s.flush()
  }
  expect(keyword()?.fg.toInts()).toEqual([106, 179, 243, 255])
  await s.mockMouse.click(pos.x, pos.y)
  await s.waitForFrame(() => app.copied.length > 0)
  expect(app.copied).toEqual([source])
})
test("code shortcut fences multiline text and link shortcut puts the cursor in the URL", async () => {
  await start()
  await s.mockInput.pasteBracketedText("one\ntwo")
  await s.flush()
  for (let i = 0; i < 7; i++) s.mockInput.pressArrow("left", { shift: true })
  s.mockInput.pressKey("m", { ctrl: true, shift: true })
  await s.waitForFrame(f => f.split("```").length === 3 && f.includes("one") && f.includes("two"))
  s.mockInput.pressEnter()
  await s.waitForFrame(f => f.includes("Write a message"))
  await s.mockInput.typeText("docs")
  for (let i = 0; i < 4; i++) s.mockInput.pressArrow("left", { shift: true })
  s.mockInput.pressKey("k", { ctrl: true, shift: true })
  await s.mockInput.typeText("https://example.com")
  await s.waitForFrame(f => f.includes("[docs](https://example.com)"))
})

test("extended mode downloads a pinned grammar on demand and highlights the block live", async () => {
  const manifestPath = fileURLToPath(import.meta.resolve("@lumis-sh/wasm-rust/lumis.json"))
  const wasmFile = readdirSync(dirname(manifestPath)).find(f => f.endsWith(".wasm"))!
  const wasmBytes = new Uint8Array(readFileSync(join(dirname(manifestPath), wasmFile)))
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
  const query: string = manifest.languages.rust.highlights
  const tgz = await new Bun.Archive(
    {
      "package/lumis.json": JSON.stringify({ ...manifest, packageName: "@lumis-sh/wasm-demolang", languages: { demolang: { aliases: [], highlights: query } } }),
      "package/tree-sitter-demolang.wasm": wasmBytes,
    },
    { compress: "gzip" },
  ).bytes()
  const sha256 = (d: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(d).digest("hex")
  const grammar: ExtendedGrammar = {
    id: "demolang", aliases: [], package: "@lumis-sh/wasm-demolang", version: "0.26.1",
    integrity: "sha512-" + new Bun.CryptoHasher("sha512").update(tgz).digest("base64"),
    wasm: "tree-sitter-demolang.wasm", wasmSha256: sha256(wasmBytes), querySha256: sha256(query), size: wasmBytes.byteLength,
  }

  const app = await renderApp({ extended: [grammar], fetch: async () => new Response(tgz) })
  s = app.setup
  await app.store.actions.send("```demolang\nfn demo() { let n = 1; }\n```")
  await s.waitForFrame(f => f.includes("fn demo()"))
  const pos = locate(s.captureCharFrame(), "fn demo()", 36)
  const fnSpan = () => s.captureSpans().lines[pos.y]?.spans.find(span => span.text.trim() === "fn")

  // In default Bundled mode, extended grammars stay plain and never hit the network.
  expect(app.fetched).toHaveLength(0)
  expect(fnSpan()).toBeUndefined()

  // Switching to Extended downloads the grammar and highlights the existing block live.
  app.prefs.update({ syntax: "extended" })
  for (let i = 0; i < 80 && !fnSpan(); i++) {
    await Bun.sleep(20)
    await s.flush()
  }
  expect(app.fetched).toHaveLength(1)
  expect(fnSpan()?.fg.toInts()).toEqual([106, 179, 243, 255])
})