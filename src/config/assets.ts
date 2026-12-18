import { existsSync, realpathSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

export interface RuntimeEnv {
  execPath?: string
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  /** Path to the calling module (used to locate package assets in dev and npm installs). */
  moduleUrl?: string
}

/** Directory containing the running executable, resolving symlinks (e.g. ~/.local/bin/teletty). */
export function resolveExecDir(execPath: string = process.execPath): string {
  try {
    return dirname(realpathSync(execPath))
  } catch {
    return dirname(execPath)
  }
}

export function tdjsonFilename(platform: NodeJS.Platform = process.platform): string {
  if (platform === "win32") return "tdjson.dll"
  if (platform === "darwin") return "libtdjson.dylib"
  return "libtdjson.so"
}

/**
 * Locate libtdjson: TELETTY_TDJSON env var wins, then a library shipped next to the compiled
 * binary (release archive layout). Returns undefined so TdlibService falls back to prebuilt-tdlib.
 */
export function findBundledTdjson(opts: RuntimeEnv = {}): string | undefined {
  const env = opts.env ?? process.env
  if (env.TELETTY_TDJSON) return env.TELETTY_TDJSON
  const sibling = join(resolveExecDir(opts.execPath), tdjsonFilename(opts.platform))
  return existsSync(sibling) ? sibling : undefined
}

/**
 * Locate the extracted bundled syntax grammars directory shipped next to a compiled binary.
 * Returns undefined in dev / npm installs so syntax.ts resolves grammars from node_modules.
 */
export function findBundledGrammarsDir(opts: Pick<RuntimeEnv, "execPath"> = {}): string | undefined {
  const dir = join(resolveExecDir(opts.execPath), "grammars")
  return existsSync(dir) ? dir : undefined
}

/**
 * Locate assets/demo across all three layouts:
 * 1. Standalone release binary: <execDir>/assets/demo
 * 2. Bundled npm package (dist/cli.js): <moduleDir>/../assets/demo
 * 3. Source tree (src/telegram/demo.ts or src/config/assets.ts): <moduleDir>/../../assets/demo
 */
export function findDemoAssetsDir(opts: Pick<RuntimeEnv, "execPath" | "moduleUrl"> = {}): string {
  const candidates = [join(resolveExecDir(opts.execPath), "assets", "demo")]
  const moduleUrl = opts.moduleUrl ?? import.meta.url
  if (moduleUrl.startsWith("file:")) {
    const modDir = dirname(fileURLToPath(moduleUrl))
    candidates.push(join(modDir, "..", "assets", "demo"))
    candidates.push(join(modDir, "..", "..", "assets", "demo"))
  }
  for (const dir of candidates) {
    if (existsSync(dir)) return dir
  }
  return candidates[candidates.length - 1]!
}
