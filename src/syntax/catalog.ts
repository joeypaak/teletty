/**
 * Which code-block languages teletty can highlight, and where each grammar comes from.
 *
 * - OpenTUI's own parsers (JS, TS, TSX, Markdown, Zig) and tree-sitter-python ship with teletty.
 * - `bundledLumis`: lumis WASM packages installed as dependencies (offline).
 * - `extendedGrammars`: pinned lumis packages fetched from npm on first use, in Extended mode only.
 *   Regenerate the list with `bun scripts/syntax-catalog.ts`.
 */
import type { SyntaxMode } from "../config/config"
import extended from "./extended.json" with { type: "json" }

export type { SyntaxMode }

export const NPM_REGISTRY = "https://registry.npmjs.org"

export interface LumisGrammar {
  id: string
  /** Extra tags people put after ``` for this language. */
  aliases: string[]
  package: string
}

export interface ExtendedGrammar extends LumisGrammar {
  version: string
  /** npm's Subresource Integrity string for the tarball (SHA-512). */
  integrity: string
  /** Parser file name inside the package. */
  wasm: string
  wasmSha256: string
  querySha256: string
  size: number
}

/** A lumis package's `lumis.json`: the parser's digest and each language's self-contained queries. */
export interface LumisManifest {
  packageName: string
  version: string
  parser: { sha256: string; size: number }
  languages: Record<string, { aliases?: string[]; highlights?: string }>
}

export function parseManifest(json: unknown): LumisManifest | undefined {
  if (typeof json !== "object" || json === null) return
  const m = json as Partial<LumisManifest>
  if (typeof m.packageName !== "string" || typeof m.version !== "string") return
  if (typeof m.parser?.sha256 !== "string" || typeof m.languages !== "object" || m.languages === null) return
  return m as LumisManifest
}

export const tarballUrl = (g: Pick<ExtendedGrammar, "package" | "version">) =>
  `${NPM_REGISTRY}/${g.package}/-/${g.package.split("/")[1]}-${g.version}.tgz`

/** Grammars OpenTUI registers itself. Tag → OpenTUI filetype. */
const openTui: Record<string, string> = {
  js: "javascript", jsx: "javascript", javascript: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", typescript: "typescript", mts: "typescript", cts: "typescript",
  tsx: "typescriptreact", typescriptreact: "typescriptreact",
  md: "markdown", markdown: "markdown", zig: "zig",
}

export const pythonTags = ["python", "py", "python3", "py3", "gyp"]

const lumis = (id: string, ...aliases: string[]): LumisGrammar => ({ id, aliases, package: `@lumis-sh/wasm-${id}` })
export const bundledLumis: LumisGrammar[] = [
  lumis("bash", "console", "sh", "sh-session", "shell", "shell-session", "terminal", "shellscript"),
  lumis("c", "h"), lumis("cpp", "c++", "cc", "cxx", "hpp", "hh"), lumis("csharp", "c#", "cs"),
  lumis("css"), lumis("diff", "patch", "udiff"), lumis("dockerfile", "docker", "containerfile"),
  lumis("go", "golang"), lumis("html", "htm", "xhtml"), lumis("java"),
  lumis("json", "jsonc", "jsonld"), lumis("kotlin", "kt", "kts"), lumis("lua"),
  lumis("php"), lumis("powershell", "pwsh", "ps1", "ps"), lumis("regex", "regexp"),
  lumis("ruby", "rb", "gemfile"), lumis("rust", "rs"), lumis("sql", "psql", "mysql", "postgresql", "sqlite"),
  lumis("swift"), lumis("toml"), lumis("xml", "svg", "plist", "xsd", "xsl"), lumis("yaml", "yml"),
]

/** Common short tags for the downloadable languages, beyond the aliases lumis lists. */
const extendedAliases: Record<string, string[]> = {
  clojure: ["clj", "cljs", "cljc", "edn"], commonlisp: ["lisp", "cl"],
  elixir: ["ex", "exs"], "embedded-template": ["erb", "ejs"], erlang: ["erl", "hrl"],
  fsharp: ["fs", "f#", "fsx"], graphql: ["gql"], haskell: ["hs"],
  julia: ["jl"], latex: ["tex"], make: ["makefile", "mk"],
  objc: ["objective-c", "objectivec"], ocaml: ["ml"], ocaml_interface: ["mli"],
  perl: ["pl", "pm"], protobuf: ["proto"], r: ["rlang"],
  scala: ["sc"], solidity: ["sol"], terraform: ["tf", "tfvars"], typst: ["typ"],
  vim: ["vimscript", "viml"], nushell: ["nu"], wat: ["wast"], glsl: ["vert", "frag"],
  dot: ["graphviz", "gv"], ini: ["cfg", "conf"], scheme: ["scm"], racket: ["rkt"],
}

export const extendedGrammars: ExtendedGrammar[] = (extended as ExtendedGrammar[])
  .map(g => ({ ...g, aliases: [...new Set([...g.aliases, ...(extendedAliases[g.id] ?? [])])] }))

export type GrammarSource =
  | { kind: "opentui"; filetype: string }
  | { kind: "python" }
  | { kind: "bundled"; grammar: LumisGrammar }
  | { kind: "extended"; grammar: ExtendedGrammar }

function tagTable(extendedList: ExtendedGrammar[]): Map<string, GrammarSource> {
  const table = new Map<string, GrammarSource>()
  const add = (tags: string[], source: GrammarSource) => { for (const t of tags) if (!table.has(t)) table.set(t, source) }
  for (const [tag, filetype] of Object.entries(openTui)) add([tag], { kind: "opentui", filetype })
  add(pythonTags, { kind: "python" })
  for (const g of bundledLumis) add([g.id, ...g.aliases], { kind: "bundled", grammar: g })
  for (const g of extendedList) add([g.id, ...g.aliases], { kind: "extended", grammar: g })
  return table
}

/** Tag → grammar lookup. Built once per Syntax instance (it's static data). */
export function createGrammarLookup(extendedList: ExtendedGrammar[] = extendedGrammars) {
  const table = tagTable(extendedList)
  return (tag: string | undefined): GrammarSource | undefined => {
    if (!tag) return
    return table.get(tag.trim().toLowerCase())
  }
}
