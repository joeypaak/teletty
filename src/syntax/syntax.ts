/**
 * Turns a code block's language tag into an OpenTUI filetype, loading grammars as needed.
 *
 * Bundled grammars are registered on first use (no network). In Extended mode, a pinned
 * grammar is downloaded from npm the first time a block needs it: the tarball must match
 * its SHA-512 integrity, and the extracted parser and highlight query must match their
 * pinned SHA-256 digests before being cached on disk.
 */
import { addDefaultParsers, getTreeSitterClient, type FiletypeParserOptions } from "@opentui/core"
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { createStore } from "solid-js/store"
import type { Logger } from "../log"
import { nullLogger } from "../log"
import {
  createGrammarLookup, NPM_REGISTRY, parseManifest, tarballUrl,
  type ExtendedGrammar, type LumisGrammar, type SyntaxMode,
} from "./catalog"

export { NPM_REGISTRY, tarballUrl }
const RETRY_AFTER_MS = 60_000
const FETCH_TIMEOUT_MS = 30_000
const MAX_TARBALL_OVERHEAD = 4 * 1024 * 1024

export type GrammarState = "loading" | "ready" | "failed"

export interface SyntaxOptions {
  /** Where extracted queries and downloaded grammars are kept, e.g. ~/.cache/teletty/syntax. */
  cacheDir: string
  /** Pre-extracted bundled grammars directory (shipped next to compiled release binaries). */
  bundledDir?: string
  mode: () => SyntaxMode
  fetch?: (url: string) => Promise<Response>
  /** Hand a parser to OpenTUI. Tests can capture it instead. */
  register?: (parser: FiletypeParserOptions) => void
  /** Override the downloadable catalog (defaults to pinned extended.json). Used by offline tests. */
  extended?: ExtendedGrammar[]
  log?: Logger
  now?: () => number
}

/**
 * Register with OpenTUI now (if its worker is running) and for any in-flight or later start.
 * If initialization is already in progress past registerDefaultParsers(), waiting on
 * initialize() queues addFiletypeParser() ahead of any highlightOnce() that awaits it next.
 */
export function registerWithOpenTui(parser: FiletypeParserOptions) {
  addDefaultParsers([parser])
  const client = getTreeSitterClient()
  if (client.isInitialized()) client.addFiletypeParser(parser)
  else void client.initialize().then(() => { if (client.isInitialized()) client.addFiletypeParser(parser) }).catch(() => {})
}

const sha256 = (data: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(data).digest("hex")

export function createSyntax(opts: SyntaxOptions) {
  const log = opts.log ?? nullLogger
  const register = opts.register ?? registerWithOpenTui
  const doFetch = opts.fetch ?? ((url: string) => fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }))
  const now = opts.now ?? Date.now
  const lookup = createGrammarLookup(opts.extended)
  const [states, setStates] = createStore<Record<string, GrammarState>>({})
  const failedAt = new Map<string, number>()
  const pending = new Map<string, Promise<void>>()
  let tmpSeq = 0

  function writeAtomic(path: string, data: string | Uint8Array) {
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.${tmpSeq++}.tmp`
    writeFileSync(tmp, data)
    renameSync(tmp, path)
  }

  function bundledPackage(g: LumisGrammar) {
    const manifestPath = fileURLToPath(import.meta.resolve(`${g.package}/lumis.json`))
    const manifest = parseManifest(JSON.parse(readFileSync(manifestPath, "utf8")))
    const wasm = readdirSync(dirname(manifestPath)).find(f => f.endsWith(".wasm"))
    const query = manifest && Object.values(manifest.languages)[0]?.highlights
    if (!manifest || !wasm || !query) throw new Error(`${g.package} has no parser or highlight query`)
    return { wasm: join(dirname(manifestPath), wasm), query }
  }

  // Bundled grammars load synchronously, so they don't need reactive state.
  const bundledLoaded = new Map<string, boolean>()
  function loadBundled(g: LumisGrammar): boolean {
    const known = bundledLoaded.get(g.id)
    if (known !== undefined) return known
    try {
      const prebuiltWasm = opts.bundledDir && join(opts.bundledDir, g.id, "parser.wasm")
      const prebuiltQuery = opts.bundledDir && join(opts.bundledDir, g.id, "highlights.scm")
      if (prebuiltWasm && prebuiltQuery && existsSync(prebuiltWasm) && existsSync(prebuiltQuery)) {
        register({ filetype: g.id, wasm: prebuiltWasm, queries: { highlights: [prebuiltQuery] } })
      } else {
        const { wasm, query } = bundledPackage(g)
        // Content-hashed filename so package upgrades never reuse a stale query file.
        const file = join(opts.cacheDir, "bundled", `${g.id}-${sha256(query).slice(0, 12)}.scm`)
        if (!existsSync(file)) writeAtomic(file, query)
        register({ filetype: g.id, wasm, queries: { highlights: [file] } })
      }
      bundledLoaded.set(g.id, true)
    } catch (e) {
      log.warn(`syntax: can't load ${g.id}`, e)
      bundledLoaded.set(g.id, false)
    }
    return bundledLoaded.get(g.id)!
  }

  let pythonLoaded: boolean | undefined
  function loadPython(): boolean {
    if (pythonLoaded !== undefined) return pythonLoaded
    try {
      const prebuiltWasm = opts.bundledDir && join(opts.bundledDir, "python", "parser.wasm")
      const prebuiltQuery = opts.bundledDir && join(opts.bundledDir, "python", "highlights.scm")
      const wasm = prebuiltWasm && existsSync(prebuiltWasm)
        ? prebuiltWasm
        : fileURLToPath(import.meta.resolve("tree-sitter-python/tree-sitter-python.wasm"))
      const query = prebuiltQuery && existsSync(prebuiltQuery)
        ? prebuiltQuery
        : fileURLToPath(import.meta.resolve("tree-sitter-python/queries/highlights.scm"))
      register({ filetype: "python", wasm, queries: { highlights: [query] } })
      pythonLoaded = true
    } catch (e) {
      log.warn("syntax: can't load python", e)
      pythonLoaded = false
    }
    return pythonLoaded
  }

  /** Ensure a pinned package is on disk (from cache if digests match, else from npm) and register it. */
  async function installNow(g: ExtendedGrammar) {
    const dir = join(opts.cacheDir, "extended", `${g.id}-${g.version}`)
    const wasm = join(dir, "parser.wasm")
    const queryFile = join(dir, "highlights.scm")
    const cached =
      existsSync(wasm) &&
      existsSync(queryFile) &&
      sha256(await Bun.file(wasm).bytes()) === g.wasmSha256 &&
      sha256(await Bun.file(queryFile).bytes()) === g.querySha256

    if (!cached) {
      const url = tarballUrl(g)
      log.info(`syntax: downloading ${g.package}@${g.version}`)
      const res = await doFetch(url)
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
      const maxBytes = g.size + MAX_TARBALL_OVERHEAD
      const contentLength = Number(res.headers.get("content-length") ?? 0)
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        throw new Error(`${g.package}@${g.version}: tarball too large (${contentLength} bytes)`)
      }
      const tgz = new Uint8Array(await res.arrayBuffer())
      if (tgz.byteLength > maxBytes) {
        throw new Error(`${g.package}@${g.version}: tarball too large (${tgz.byteLength} bytes)`)
      }
      if ("sha512-" + new Bun.CryptoHasher("sha512").update(tgz).digest("base64") !== g.integrity) {
        throw new Error(`${g.package}@${g.version}: tarball doesn't match its pinned integrity`)
      }
      const files = await new Bun.Archive(tgz).files()
      const manifestFile = files.get("package/lumis.json")
      const wasmFile = files.get(`package/${g.wasm}`)
      const manifest = manifestFile && parseManifest(JSON.parse(await manifestFile.text()))
      if (!manifest || !wasmFile) throw new Error(`${g.package}: missing lumis.json or ${g.wasm}`)
      const wasmBytes = await wasmFile.bytes()
      if (sha256(wasmBytes) !== g.wasmSha256) throw new Error(`${g.package}: parser doesn't match its pinned SHA-256`)
      const query = Object.values(manifest.languages)[0]?.highlights
      if (!query || sha256(query) !== g.querySha256) throw new Error(`${g.package}: highlight query doesn't match its pinned SHA-256`)
      // Stage, then swap in, so a crash never leaves a half-written grammar behind.
      const staging = `${dir}.${process.pid}.${tmpSeq++}.partial`
      rmSync(staging, { recursive: true, force: true })
      mkdirSync(staging, { recursive: true })
      writeFileSync(join(staging, "parser.wasm"), wasmBytes)
      writeFileSync(join(staging, "highlights.scm"), query)
      rmSync(dir, { recursive: true, force: true })
      renameSync(staging, dir)
    }

    register({ filetype: g.id, wasm, queries: { highlights: [queryFile] } })
  }

  function install(g: ExtendedGrammar) {
    if (pending.has(g.id)) return
    setStates(g.id, "loading")
    const job = installNow(g)
      .then(() => { setStates(g.id, "ready") })
      .catch(e => {
        log.warn(`syntax: can't install ${g.id}`, e)
        failedAt.set(g.id, now())
        setStates(g.id, "failed")
      })
      .finally(() => { pending.delete(g.id) })
    pending.set(g.id, job)
  }

  return {
    /**
     * The OpenTUI filetype for a tag, or undefined to show plain code. Reactive: it changes
     * with the mode and when a download finishes. Never starts a download (see `request`).
     */
    filetype(tag: string | undefined): string | undefined {
      const mode = opts.mode()
      if (mode === "off") return
      const source = lookup(tag)
      switch (source?.kind) {
        case "opentui": return source.filetype
        case "python": return loadPython() ? "python" : undefined
        case "bundled": return loadBundled(source.grammar) ? source.grammar.id : undefined
        case "extended": return mode === "extended" && states[source.grammar.id] === "ready" ? source.grammar.id : undefined
      }
    },
    /** In Extended mode, start fetching the tag's grammar if it isn't installed yet. */
    request(tag: string | undefined) {
      if (opts.mode() !== "extended") return
      const source = lookup(tag)
      if (source?.kind !== "extended") return
      const id = source.grammar.id
      const state = states[id]
      if (state === "ready" || state === "loading") return
      if (state === "failed" && now() - (failedAt.get(id) ?? 0) < RETRY_AFTER_MS) return
      install(source.grammar)
    },
    state: (tag: string | undefined): GrammarState | undefined => {
      const source = lookup(tag)
      if (source?.kind === "extended") return states[source.grammar.id]
    },
  }
}

export type Syntax = ReturnType<typeof createSyntax>
