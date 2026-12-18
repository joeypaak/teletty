import { readdirSync, readFileSync } from "node:fs"
import { basename, extname, join } from "node:path"

/**
 * ASCII-art wallpapers for the bubble layout.
 *
 * Built-in patterns are original to teletty. Users add their own as .txt files in
 * `~/.config/teletty/wallpapers/`, e.g. art they generate from their own photos at
 * https://www.ascii-magic.com (exported as plain text). Colors in the file are
 * ignored: wallpapers are drawn in the theme's faint `wallpaper` color.
 */
export interface Wallpaper {
  name: string
  /** Lines padded to equal width. */
  lines: string[]
  width: number
  /** "tile" repeats small patterns; "center" places a picture in the middle. */
  fit: "tile" | "center"
  source: "builtin" | "user"
}

// Strips ANSI escape sequences (colors, cursor moves) from exported art.
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g

export function parseArt(name: string, text: string, source: Wallpaper["source"], fit?: Wallpaper["fit"]): Wallpaper | null {
  let lines = text.replace(ANSI, "").replace(/\t/g, "    ").replace(/\r/g, "").split("\n").map((l) => l.trimEnd())
  while (lines.length && !lines[0]) lines.shift()
  while (lines.length && !lines.at(-1)) lines.pop()
  if (lines.length === 0) return null
  const width = Math.max(...lines.map((l) => Bun.stringWidth(l)))
  lines = lines.map((l) => l + " ".repeat(width - Bun.stringWidth(l)))
  // Small art reads as a pattern; anything bigger is a picture.
  return { name, lines, width, fit: fit ?? (width <= 40 && lines.length <= 16 ? "tile" : "center"), source }
}

const doodles = `
   ✈          ·         ✉            
         ·          ☾         ·      
  ·          ♪           ·        ✦  
       ✦          ·          ✈       
 ☾          ·         ✉          ·   
      ·          ✦         ·         
            ♪          ·        ☾    
   ·            ✈           ·        `

const dots = `
 ·     ·     ·     ·  
    ·     ·     ·     
 ·     ·     ·     ·  
    ·     ·     ·     `

const waves = `
  ˜˜˜      ˜˜˜      ˜˜˜      ˜˜˜     
      ˜˜˜      ˜˜˜      ˜˜˜      ˜˜˜ 
                                     
 ˜˜˜      ˜˜˜      ˜˜˜      ˜˜˜      
     ˜˜˜      ˜˜˜      ˜˜˜      ˜˜˜  
                                     `

const grid = `
┼───────┼───────
│       │       
│   ·   │   ·   
│       │       `

export const builtinWallpapers: Wallpaper[] = [
  parseArt("doodles", doodles, "builtin", "tile")!,
  parseArt("dots", dots, "builtin", "tile")!,
  parseArt("waves", waves, "builtin", "tile")!,
  parseArt("grid", grid, "builtin", "tile")!,
]

/** Read every *.txt in `dir`. Missing directory = no user wallpapers. */
export function loadUserWallpapers(dir: string): { wallpapers: Wallpaper[]; warnings: string[] } {
  const wallpapers: Wallpaper[] = []
  const warnings: string[] = []
  let files: string[] = []
  try {
    files = readdirSync(dir).filter((f) => extname(f).toLowerCase() === ".txt")
  } catch {
    return { wallpapers, warnings }
  }
  for (const file of files.sort()) {
    try {
      const art = parseArt(basename(file, extname(file)), readFileSync(join(dir, file), "utf8"), "user")
      if (art) wallpapers.push(art)
      else warnings.push(`wallpaper ${file} is empty`)
    } catch (e) {
      warnings.push(`couldn't read wallpaper ${file}: ${e instanceof Error ? e.message : e}`)
    }
  }
  return { wallpapers, warnings }
}

/** Cut a string to exactly `width` cells (wide characters that don't fit become spaces). */
function cutCells(s: string, width: number): string {
  let out = ""
  let used = 0
  for (const ch of s) {
    const w = Bun.stringWidth(ch)
    if (used + w > width) break
    out += ch
    used += w
  }
  return out + " ".repeat(width - used)
}

/** Render a wallpaper to exactly `width`×`height` cells. */
export function renderWallpaper(wp: Wallpaper, width: number, height: number): string {
  if (width <= 0 || height <= 0) return ""
  const rows: string[] = []
  if (wp.fit === "tile") {
    const reps = Math.ceil(width / wp.width) + 1
    for (let y = 0; y < height; y++) rows.push(cutCells(wp.lines[y % wp.lines.length]!.repeat(reps), width))
  } else {
    const top = Math.floor((height - wp.lines.length) / 2)
    const left = Math.floor((width - wp.width) / 2)
    for (let y = 0; y < height; y++) {
      const line = wp.lines[y - top]
      if (line === undefined) rows.push(" ".repeat(width))
      else if (left >= 0) rows.push(cutCells(" ".repeat(left) + line, width))
      else rows.push(cutCells([...line].slice(-left).join(""), width)) // crop both sides of wide art
    }
  }
  return rows.join("\n")
}