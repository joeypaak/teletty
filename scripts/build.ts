/**
 * Build teletty for distribution:
 * - `bun scripts/build.ts npm`     → dist/cli.js (for npm / bunx teletty)
 * - `bun scripts/build.ts release` → dist/release/teletty-<target>.tar.gz + .sha256 (for GitHub Releases / install.sh)
 *
 * Pass `--allow-missing-keys` for local test builds without TELETTY_API_ID / TELETTY_API_HASH.
 */
import solidPlugin from "@opentui/solid/bun-plugin"
import type { BunPlugin } from "bun"
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { bundledLumis, parseManifest } from "../src/syntax/catalog"

type ReleaseTarget = "darwin-arm64" | "darwin-x64" | "linux-x64" | "linux-arm64"

interface TargetSpec {
  tdlAddon: string
  tdjsonPkg: string
  tdjsonFile: string
}

const TARGETS: Record<ReleaseTarget, TargetSpec> = {
  "darwin-arm64": {
    tdlAddon: "node_modules/tdl/prebuilds/darwin-arm64/tdl.node",
    tdjsonPkg: "@prebuilt-tdlib/darwin-arm64",
    tdjsonFile: "libtdjson.dylib",
  },
  "darwin-x64": {
    tdlAddon: "node_modules/tdl/prebuilds/darwin-x64/tdl.node",
    tdjsonPkg: "@prebuilt-tdlib/darwin-x64",
    tdjsonFile: "libtdjson.dylib",
  },
  "linux-x64": {
    tdlAddon: "node_modules/tdl/prebuilds/linux-x64/tdl.glibc.node",
    tdjsonPkg: "@prebuilt-tdlib/linux-x64-glibc",
    tdjsonFile: "libtdjson.so",
  },
  "linux-arm64": {
    tdlAddon: "node_modules/tdl/prebuilds/linux-arm64/tdl.armv8.glibc.node",
    tdjsonPkg: "@prebuilt-tdlib/linux-arm64-glibc",
    tdjsonFile: "libtdjson.so",
  },
}

const ALL_OPENTUI_NATIVE_PKGS = [
  "@opentui/core-darwin-arm64",
  "@opentui/core-darwin-x64",
  "@opentui/core-linux-x64",
  "@opentui/core-linux-arm64",
  "@opentui/core-linux-x64-musl",
  "@opentui/core-linux-arm64-musl",
  "@opentui/core-win32-x64",
  "@opentui/core-win32-arm64",
]

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..")

function readDefine(allowMissingKeys: boolean): Record<string, string> {
  const apiId = process.env.TELETTY_API_ID?.trim()
  const apiHash = process.env.TELETTY_API_HASH?.trim()
  if (!apiId || !apiHash) {
    if (!allowMissingKeys) {
      throw new Error("TELETTY_API_ID and TELETTY_API_HASH must be set (or pass --allow-missing-keys for local smoke tests)")
    }
    return {}
  }
  const parsedId = Number(apiId)
  if (!Number.isInteger(parsedId) || parsedId <= 0) {
    throw new Error("TELETTY_API_ID must be a positive integer")
  }
  return {
    TELETTY_BUILD_API_ID: JSON.stringify(apiId),
    TELETTY_BUILD_API_HASH: JSON.stringify(apiHash),
  }
}

function assertSuccess(res: Awaited<ReturnType<typeof Bun.build>>, label: string) {
  if (res.success) return
  for (const log of res.logs) console.error(log)
  throw new Error(`${label} failed`)
}

/**
 * Replaces tdl's runtime `node-gyp-build` lookup with a static import of the target's `.node`
 * addon so `bun build --compile` embeds it cleanly into the standalone binary.
 */
function tdlPrebuildPlugin(addonPath: string): BunPlugin {
  return {
    name: "teletty-tdl-prebuild",
    setup(build) {
      build.onResolve({ filter: /^node-gyp-build$/ }, () => ({
        path: "node-gyp-build",
        namespace: "teletty-tdl-prebuild",
      }))
      build.onLoad({ filter: /.*/, namespace: "teletty-tdl-prebuild" }, () => ({
        contents: `import addon from ${JSON.stringify(addonPath)}; export default function() { return addon; }`,
        loader: "js",
      }))
    },
  }
}

function copyBundledGrammars(destDir: string) {
  for (const g of bundledLumis) {
    const manifestPath = fileURLToPath(import.meta.resolve(`${g.package}/lumis.json`))
    const pkgDir = dirname(manifestPath)
    const manifest = parseManifest(JSON.parse(readFileSync(manifestPath, "utf8")))
    const wasmName = readdirSync(pkgDir).find((f) => f.endsWith(".wasm"))
    const query = manifest && Object.values(manifest.languages)[0]?.highlights
    if (!manifest || !wasmName || !query) {
      throw new Error(`${g.package} is missing its parser.wasm or highlight query`)
    }
    const out = join(destDir, g.id)
    mkdirSync(out, { recursive: true })
    copyFileSync(join(pkgDir, wasmName), join(out, "parser.wasm"))
    writeFileSync(join(out, "highlights.scm"), query)
  }

  const pyOut = join(destDir, "python")
  mkdirSync(pyOut, { recursive: true })
  copyFileSync(fileURLToPath(import.meta.resolve("tree-sitter-python/tree-sitter-python.wasm")), join(pyOut, "parser.wasm"))
  copyFileSync(fileURLToPath(import.meta.resolve("tree-sitter-python/queries/highlights.scm")), join(pyOut, "highlights.scm"))
}

function runChecked(cmd: string[], cwd: string) {
  const proc = Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" })
  if (proc.exitCode !== 0) {
    throw new Error(`Command failed (${proc.exitCode}): ${cmd.join(" ")}`)
  }
}

/**
 * Packages the npm bundle must contain. At runtime Bun resolves an external `solid-js` to its
 * server build (no reactivity), which breaks rendering; bundled, the Solid plugin swaps in the
 * client build. Everything that imports `solid-js` must be bundled too so there is one copy.
 */
const NPM_BUNDLED = new Set(["solid-js", "@opentui/solid", "@opentui/keymap", "@opentui/qrcode"])

function npmExternals(): string[] {
  const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"))
  return Object.keys(pkg.dependencies ?? {})
    .filter((name) => !NPM_BUNDLED.has(name))
    .flatMap((name) => [name, `${name}/*`])
}

async function buildNpm(allowMissingKeys: boolean) {
  const outdir = join(rootDir, "dist")
  mkdirSync(outdir, { recursive: true })
  const res = await Bun.build({
    entrypoints: [join(rootDir, "src/index.tsx")],
    outdir,
    naming: "cli.js",
    target: "bun",
    external: npmExternals(),
    plugins: [solidPlugin],
    banner: "#!/usr/bin/env bun",
    define: readDefine(allowMissingKeys),
  })
  assertSuccess(res, "npm build")
  const outFile = join(outdir, "cli.js")
  if (/from\s*"solid-js|require\("solid-js/.test(readFileSync(outFile, "utf8"))) {
    throw new Error("npm build left solid-js external; Bun would load its server build at runtime")
  }
  chmodSync(outFile, 0o755)
  console.log(`Built ${outFile}`)
}

async function buildRelease(allowMissingKeys: boolean, targetArg: string | undefined, outdirArg: string | undefined) {
  const target = (targetArg ?? `${process.platform}-${process.arch}`) as ReleaseTarget
  const spec = TARGETS[target]
  if (!spec) {
    throw new Error(`Unsupported release target: ${target}. Expected one of: ${Object.keys(TARGETS).join(", ")}`)
  }
  const hostTarget = `${process.platform}-${process.arch}`
  if (target !== hostTarget) {
    throw new Error(`Release target ${target} must be built natively on ${target} (host is ${hostTarget})`)
  }

  const addonPath = join(rootDir, spec.tdlAddon)
  if (!existsSync(addonPath)) throw new Error(`Missing tdl prebuild addon at ${addonPath}`)

  const tdjsonSource = fileURLToPath(import.meta.resolve(`${spec.tdjsonPkg}/${spec.tdjsonFile}`))
  if (!existsSync(tdjsonSource)) throw new Error(`Missing ${spec.tdjsonFile} at ${tdjsonSource}`)

  const outdir = resolve(rootDir, outdirArg ?? "dist/release")
  const bundleName = `teletty-${target}`
  const stageDir = join(outdir, bundleName)
  rmSync(stageDir, { recursive: true, force: true })
  mkdirSync(stageDir, { recursive: true })

  const binPath = join(stageDir, "teletty")
  const define = readDefine(allowMissingKeys)
  if (target.startsWith("linux-")) {
    define["process.env.OPENTUI_LIBC"] = JSON.stringify("glibc")
  }
  const external = ALL_OPENTUI_NATIVE_PKGS.filter((pkg) => pkg !== `@opentui/core-${target}`)
  const res = await Bun.build({
    entrypoints: [join(rootDir, "src/index.tsx")],
    plugins: [solidPlugin, tdlPrebuildPlugin(addonPath)],
    external,
    compile: {
      outfile: binPath,
      autoloadBunfig: false,
      autoloadDotenv: false,
      autoloadTsconfig: false,
    },
    define,
  })
  assertSuccess(res, `release build (${target})`)
  chmodSync(binPath, 0o755)

  if (process.platform === "darwin") {
    runChecked(["codesign", "--force", "--sign", "-", binPath], rootDir)
  }

  copyFileSync(tdjsonSource, join(stageDir, spec.tdjsonFile))
  copyBundledGrammars(join(stageDir, "grammars"))
  cpSync(join(rootDir, "assets/demo"), join(stageDir, "assets/demo"), { recursive: true })
  copyFileSync(join(rootDir, "LICENSE"), join(stageDir, "LICENSE"))
  copyFileSync(join(rootDir, "README.md"), join(stageDir, "README.md"))

  const archiveName = `${bundleName}.tar.gz`
  const archivePath = join(outdir, archiveName)
  rmSync(archivePath, { force: true })
  runChecked(["tar", "-czf", archivePath, "-C", outdir, bundleName], rootDir)

  const archiveBytes = await Bun.file(archivePath).bytes()
  const hash = new Bun.CryptoHasher("sha256").update(archiveBytes).digest("hex")
  const shaPath = `${archivePath}.sha256`
  writeFileSync(shaPath, `${hash}  ${archiveName}\n`)

  console.log(`Built ${archivePath} (${(archiveBytes.byteLength / (1024 * 1024)).toFixed(1)} MB)`)
  console.log(`SHA-256: ${hash}`)
}

const args = process.argv.slice(2)
const mode = args[0]
const allowMissingKeys = args.includes("--allow-missing-keys")
const flagValue = (name: string) => args.find((a) => a.startsWith(`${name}=`))?.slice(name.length + 1)

if (mode === "npm") {
  await buildNpm(allowMissingKeys)
} else if (mode === "release") {
  await buildRelease(allowMissingKeys, flagValue("--target"), flagValue("--outdir"))
} else {
  console.error("Usage: bun scripts/build.ts <npm|release> [--allow-missing-keys] [--target=...] [--outdir=...]")
  process.exit(1)
}
