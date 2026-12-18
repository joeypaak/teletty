import { existsSync } from "node:fs"
import { extname, join } from "node:path"

/** Open a URL with the system's handler (browser, mail app…). Output never reaches the terminal. */
export function openExternal(url: string) {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open"
  try {
    Bun.spawn([cmd, url], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })
    return true
  } catch {
    return false
  }
}

/** `dir/name`, or `dir/name (2).ext` and so on if that's taken. */
export function freeName(dir: string, name: string): string {
  const safe = name.replace(/[/\\]/g, "_")
  const ext = extname(safe)
  const stem = safe.slice(0, safe.length - ext.length)
  let path = join(dir, safe)
  for (let n = 2; existsSync(path); n++) path = join(dir, `${stem} (${n})${ext}`)
  return path
}
