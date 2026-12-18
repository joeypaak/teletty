import { getTreeSitterClient, type FiletypeParserOptions } from "@opentui/core"
import { afterAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createSignal } from "solid-js"
import {
  bundledLumis, createGrammarLookup, extendedGrammars, NPM_REGISTRY, pythonTags, tarballUrl,
  type ExtendedGrammar, type SyntaxMode,
} from "../src/syntax/catalog"
import { createSyntax } from "../src/syntax/syntax"

const tempDirs: string[] = []
function makeCache() {
  const dir = mkdtempSync(join(tmpdir(), "teletty-syntax-test-"))
  tempDirs.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

const sha256 = (data: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(data).digest("hex")
const sri512 = (data: Uint8Array) => "sha512-" + new Bun.CryptoHasher("sha512").update(data).digest("base64")

/** Build a real gzipped npm-style tarball in memory from a local bundled Lumis package. */
async function buildFakeTarball(opts: { id?: string; pkg?: string; corruptWasm?: boolean; corruptQuery?: boolean } = {}) {
  const id = opts.id ?? "fakeext"
  const pkg = opts.pkg ?? "@lumis-sh/wasm-fakeext"
  const manifestPath = fileURLToPath(import.meta.resolve("@lumis-sh/wasm-toml/lumis.json"))
  const wasmPath = join(dirname(manifestPath), readdirSync(dirname(manifestPath)).find(f => f.endsWith(".wasm"))!)
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
  const realWasm = new Uint8Array(readFileSync(wasmPath))
  const realQuery: string = manifest.languages.toml.highlights
  const packedWasm = opts.corruptWasm ? new Uint8Array([...realWasm.slice(0, -1), realWasm.at(-1)! ^ 1]) : realWasm
  const packedQuery = opts.corruptQuery ? realQuery + "\n; tampered" : realQuery
  const packedManifest = {
    ...manifest,
    packageName: pkg,
    languages: { [id]: { aliases: ["fext"], highlights: packedQuery } },
  }
  const wasmFile = `tree-sitter-${id}.wasm`
  const tgz = await new Bun.Archive(
    { "package/lumis.json": JSON.stringify(packedManifest), [`package/${wasmFile}`]: packedWasm },
    { compress: "gzip" },
  ).bytes()
  const grammar: ExtendedGrammar = {
    id, aliases: ["fext"], package: pkg, version: "0.26.1",
    integrity: sri512(tgz), wasm: wasmFile,
    wasmSha256: sha256(realWasm), querySha256: sha256(realQuery), size: realWasm.byteLength,
  }
  return { tgz, grammar }
}

async function waitUntil(pred: () => boolean, timeoutMs = 2000) {
  const end = Date.now() + timeoutMs
  while (!pred() && Date.now() < end) await Bun.sleep(10)
  expect(pred()).toBe(true)
}

test("catalog has unique tags and pinned checksums for every extended grammar", () => {
  const seen = new Set<string>()
  const add = (tags: string[]) => {
    for (const t of tags) {
      expect(seen.has(t)).toBe(false)
      seen.add(t)
    }
  }
  add(pythonTags)
  for (const g of bundledLumis) add([g.id, ...g.aliases])
  for (const g of extendedGrammars) {
    add([g.id, ...g.aliases])
    expect(g.package).toBe(`@lumis-sh/wasm-${g.id}`)
    expect(g.integrity).toMatch(/^sha512-[A-Za-z0-9+/=]{80,}$/)
    expect(g.wasmSha256).toMatch(/^[0-9a-f]{64}$/)
    expect(g.querySha256).toMatch(/^[0-9a-f]{64}$/)
    expect(g.size).toBeGreaterThan(0)
    expect(tarballUrl(g)).toBe(`${NPM_REGISTRY}/${g.package}/-/wasm-${g.id}-${g.version}.tgz`)
  }
  expect(bundledLumis.length).toBe(23)
  expect(extendedGrammars.length).toBeGreaterThanOrEqual(80)
  const lookup = createGrammarLookup()
  expect(lookup("  C++ ")?.kind).toBe("bundled")
  expect(lookup("RS")?.kind).toBe("bundled")
  expect(lookup("PY3")?.kind).toBe("python")
  expect(lookup("TSX")?.kind).toBe("opentui")
  expect(lookup("Elixir")?.kind).toBe("extended")
})

test("all 23 bundled Lumis grammars register and highlight real code through OpenTUI", async () => {
  const snippets: Record<string, string> = {
    bash: "if [ -f foo ]; then echo \"hi\"; fi",
    c: "int main(void) { return 0; }",
    cpp: "std::vector<int> v; return 42;",
    csharp: "public class App { static void Main() {} }",
    css: "body { color: #fff; }",
    diff: "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-old\n+new",
    dockerfile: "FROM alpine:3.20\nRUN echo hi",
    go: "package main\nfunc main() { return }",
    html: "<div class=\"box\">hello</div>",
    java: "public class Main { int x = 1; }",
    json: "{\"key\": true, \"n\": 42}",
    kotlin: "fun main() { val x = 1 }",
    lua: "local function hi() return \"ok\" end",
    php: "<?php function hi() { return 1; }",
    powershell: "function Get-Hi { param($x) return $x }",
    regex: "^[a-z]+\\d{2,4}$",
    ruby: "def greet(name)\n  puts \"hi\"\nend",
    rust: "fn main() { let x = 42; }",
    sql: "SELECT id, name FROM users WHERE active = 1;",
    swift: "func greet() -> String { return \"hi\" }",
    toml: "[package]\nname = \"teletty\"\nport = 8080",
    xml: "<root attr=\"1\">text</root>",
    yaml: "name: teletty\nenabled: true",
  }
  expect(Object.keys(snippets).sort()).toEqual(bundledLumis.map(g => g.id).sort())

  const syntax = createSyntax({
    cacheDir: makeCache(),
    mode: () => "bundled",
    fetch: async () => { throw new Error("bundled mode must not fetch") },
  })
  const client = getTreeSitterClient()
  await client.initialize()

  for (const g of bundledLumis) {
    expect(syntax.filetype(g.id)).toBe(g.id)
    const res = await client.highlightOnce(snippets[g.id]!, g.id)
    expect(res.error).toBeUndefined()
    expect(res.highlights?.length ?? 0).toBeGreaterThan(0)
  }
})

test("modes: off disables everything, bundled never downloads, extended fetches and caches", async () => {
  const { tgz, grammar } = await buildFakeTarball()
  const [mode, setMode] = createSignal<SyntaxMode>("off")
  const registered: FiletypeParserOptions[] = []
  const fetches: string[] = []
  const cacheDir = makeCache()

  const syntax = createSyntax({
    cacheDir, mode, extended: [grammar],
    register: p => registered.push(p),
    fetch: async url => {
      fetches.push(url)
      return new Response(tgz)
    },
  })

  // Off: nothing resolves and nothing fetches.
  expect(syntax.filetype("ts")).toBeUndefined()
  expect(syntax.filetype("py")).toBeUndefined()
  expect(syntax.filetype("rust")).toBeUndefined()
  expect(syntax.filetype("fext")).toBeUndefined()
  syntax.request("fext")
  expect(registered).toHaveLength(0)
  expect(fetches).toHaveLength(0)

  // Bundled: built-in + python + bundled lumis work; extended stays plain and never fetches.
  setMode("bundled")
  expect(syntax.filetype("ts")).toBe("typescript")
  expect(syntax.filetype("py")).toBe("python")
  expect(syntax.filetype("rs")).toBe("rust")
  expect(syntax.filetype("fext")).toBeUndefined()
  syntax.request("fext")
  expect(fetches).toHaveLength(0)

  // Extended: concurrent requests deduplicate to one fetch, then mark ready.
  setMode("extended")
  expect(syntax.filetype("fext")).toBeUndefined()
  syntax.request("fakeext")
  syntax.request("fext")
  expect(syntax.state("fext")).toBe("loading")
  await waitUntil(() => syntax.state("fext") === "ready")
  expect(fetches).toEqual([tarballUrl(grammar)])
  expect(syntax.filetype("fext")).toBe("fakeext")
  const extReg = registered.find(p => p.filetype === "fakeext")
  expect(extReg && existsSync(extReg.wasm)).toBe(true)
  expect(extReg && existsSync(extReg.queries.highlights[0]!)).toBe(true)

  // Switching back to bundled or off hides extended highlighting immediately.
  setMode("bundled")
  expect(syntax.filetype("fext")).toBeUndefined()
  setMode("off")
  expect(syntax.filetype("rs")).toBeUndefined()
  setMode("extended")
  expect(syntax.filetype("fext")).toBe("fakeext")

  // Fresh instance reuses the verified disk cache with zero network requests.
  const fetches2: string[] = []
  const syntax2 = createSyntax({
    cacheDir, mode: () => "extended", extended: [grammar],
    register: () => {},
    fetch: async url => { fetches2.push(url); return new Response(tgz) },
  })
  syntax2.request("fakeext")
  await waitUntil(() => syntax2.state("fakeext") === "ready")
  expect(fetches2).toHaveLength(0)

  // Corrupted cached file on disk triggers a clean re-download.
  writeFileSync(extReg!.queries.highlights[0]!, "; corrupted")
  const fetches3: string[] = []
  const syntax3 = createSyntax({
    cacheDir, mode: () => "extended", extended: [grammar],
    register: () => {},
    fetch: async url => { fetches3.push(url); return new Response(tgz) },
  })
  syntax3.request("fakeext")
  await waitUntil(() => syntax3.state("fakeext") === "ready")
  expect(fetches3).toEqual([tarballUrl(grammar)])
})

test("extended rejects bad tarball integrity, bad parser/query digests and oversized responses", async () => {
  const good = await buildFakeTarball({ id: "tgood" })
  const badBytes = new Uint8Array(good.tgz)
  badBytes[badBytes.length - 1]! ^= 0xff

  const badWasm = await buildFakeTarball({ id: "twasm", corruptWasm: true })
  const badQuery = await buildFakeTarball({ id: "tquery", corruptQuery: true })

  for (const [label, grammar, body, headers] of [
    ["tarball integrity", good.grammar, badBytes, {}],
    ["parser sha256", badWasm.grammar, badWasm.tgz, {}],
    ["query sha256", badQuery.grammar, badQuery.tgz, {}],
    ["oversized content-length", good.grammar, good.tgz, { "content-length": String(good.grammar.size + 10_000_000) }],
  ] as const) {
    const registered: FiletypeParserOptions[] = []
    const syntax = createSyntax({
      cacheDir: makeCache(), mode: () => "extended", extended: [grammar],
      register: p => registered.push(p),
      fetch: async () => new Response(body, { headers }),
    })
    syntax.request(grammar.id)
    await waitUntil(() => syntax.state(grammar.id) === "failed")
    expect(registered, label).toHaveLength(0)
    expect(syntax.filetype(grammar.id), label).toBeUndefined()
  }
})

test("failed downloads back off for a minute, then retry and succeed", async () => {
  const { tgz, grammar } = await buildFakeTarball({ id: "tretry" })
  let clock = 1000
  let calls = 0
  const syntax = createSyntax({
    cacheDir: makeCache(), mode: () => "extended", extended: [grammar],
    register: () => {},
    now: () => clock,
    fetch: async () => {
      calls++
      return calls === 1 ? new Response("oops", { status: 503 }) : new Response(tgz)
    },
  })

  syntax.request("tretry")
  await waitUntil(() => syntax.state("tretry") === "failed")
  expect(calls).toBe(1)

  // Still inside backoff window: ignored.
  clock += 30_000
  syntax.request("tretry")
  expect(calls).toBe(1)

  // Past backoff window: retries and succeeds.
  clock += 31_000
  syntax.request("tretry")
  await waitUntil(() => syntax.state("tretry") === "ready")
  expect(calls).toBe(2)
})

test("bundledDir supplies pre-extracted grammars and python without touching cacheDir", () => {
  const dir = makeCache()
  const bundledDir = join(dir, "grammars")
  const cacheDir = join(dir, "cache")
  for (const id of ["rust", "python"]) {
    mkdirSync(join(bundledDir, id), { recursive: true })
    writeFileSync(join(bundledDir, id, "parser.wasm"), new Uint8Array([0, 97, 115, 109]))
    writeFileSync(join(bundledDir, id, "highlights.scm"), "(identifier) @variable\n")
  }

  const registered: FiletypeParserOptions[] = []
  const syntax = createSyntax({
    cacheDir,
    bundledDir,
    mode: () => "bundled",
    register: p => registered.push(p),
  })

  expect(syntax.filetype("rs")).toBe("rust")
  expect(syntax.filetype("py")).toBe("python")
  expect(registered).toEqual([
    {
      filetype: "rust",
      wasm: join(bundledDir, "rust", "parser.wasm"),
      queries: { highlights: [join(bundledDir, "rust", "highlights.scm")] },
    },
    {
      filetype: "python",
      wasm: join(bundledDir, "python", "parser.wasm"),
      queries: { highlights: [join(bundledDir, "python", "highlights.scm")] },
    },
  ])
  expect(existsSync(cacheDir)).toBe(false)
})
