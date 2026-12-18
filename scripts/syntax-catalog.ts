/**
 * Regenerate src/syntax/extended.json: the grammars teletty may download in Extended mode.
 *
 *   bun scripts/syntax-catalog.ts [cacheDir]
 *
 * Lists the @lumis-sh/wasm-* packages on npm, skips the bundled ones, downloads each
 * tarball (or reuses `cacheDir/<id>.tgz` and `<id>.meta.json`), checks npm's SHA-512
 * integrity, then loads the parser in OpenTUI's web-tree-sitter and compiles its
 * highlight query (lumis already flattens inherited queries into `lumis.json`).
 * Only grammars that pass are pinned, with tarball SHA-512 and parser/query SHA-256.
 */
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Language, Parser, Query } from "web-tree-sitter"
import { bundledLumis, NPM_REGISTRY, parseManifest, tarballUrl } from "../src/syntax/catalog"

const cacheDir = process.argv[2] ?? join(process.env.TMPDIR ?? "/tmp", "teletty-syntax-catalog")
mkdirSync(cacheDir, { recursive: true })
// Bundled elsewhere (OpenTUI, tree-sitter-python) or only useful as an injection.
const SKIP = new Set(["javascript", "typescript", "tsx", "markdown", "markdown_inline", "zig", "python", "comment", "luadoc", "javadoc", "jinja_inline"])
const sha256 = (data: Uint8Array | string) => new Bun.CryptoHasher("sha256").update(data).digest("hex")

async function cached(file: string, url: string): Promise<Uint8Array> {
  const f = Bun.file(join(cacheDir, file))
  if (await f.exists()) return f.bytes()
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  await Bun.write(f, bytes)
  return bytes
}

const search = await (await fetch(`${NPM_REGISTRY}/-/v1/search?text=%40lumis-sh%2Fwasm&size=250`)).json() as { objects: { package: { name: string; version: string } }[] }
const bundled = new Set(bundledLumis.map(g => g.id))
const packages = search.objects.map(o => o.package)
  .filter(p => p.name.startsWith("@lumis-sh/wasm-") && !p.name.startsWith("@lumis-sh/wasm-bundle"))
  .map(p => ({ ...p, id: p.name.slice("@lumis-sh/wasm-".length) }))
  .filter(p => !bundled.has(p.id) && !SKIP.has(p.id))
  .sort((a, b) => a.id.localeCompare(b.id))

await Parser.init()
const catalog = []
for (const pkg of packages) {
  try {
    const meta = JSON.parse(new TextDecoder().decode(await cached(`${pkg.id}.meta.json`, `${NPM_REGISTRY}/${pkg.name}/${pkg.version}`)))
    const expectedUrl = tarballUrl({ package: pkg.name, version: pkg.version })
    if (meta.dist.tarball !== expectedUrl) throw new Error(`unexpected tarball URL: ${meta.dist.tarball}`)
    const integrity: string = meta.dist.integrity
    const tgz = await cached(`${pkg.id}.tgz`, meta.dist.tarball)
    const digest = "sha512-" + new Bun.CryptoHasher("sha512").update(tgz).digest("base64")
    if (digest !== integrity) throw new Error("integrity mismatch")
    const files = await new Bun.Archive(tgz).files()
    const manifest = parseManifest(JSON.parse(await files.get("package/lumis.json")!.text()))
    const wasmName = [...files.keys()].find(k => k.endsWith(".wasm"))
    if (!manifest || !wasmName) throw new Error("missing lumis.json or parser")
    const wasmBytes = await files.get(wasmName)!.bytes()
    if (sha256(wasmBytes) !== manifest.parser.sha256) throw new Error("parser digest mismatch")
    const [, lang] = Object.entries(manifest.languages)[0]!
    if (!lang.highlights) throw new Error("no highlight query")
    const language = await Language.load(wasmBytes)
    new Query(language, lang.highlights).delete()
    catalog.push({
      id: pkg.id,
      aliases: (lang.aliases ?? []).filter(a => a !== pkg.id),
      package: pkg.name,
      version: pkg.version,
      integrity,
      wasm: wasmName.slice("package/".length),
      wasmSha256: manifest.parser.sha256,
      querySha256: sha256(lang.highlights),
      size: wasmBytes.byteLength,
    })
  } catch (e) {
    console.error(`skip ${pkg.id}: ${e instanceof Error ? e.message : e}`)
  }
}

const out = join(import.meta.dir, "..", "src", "syntax", "extended.json")
writeFileSync(out, JSON.stringify(catalog, null, 1) + "\n")
console.log(`${catalog.length} grammars pinned in ${out}`)
