import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { mergePrefs } from "../src/state/prefs"
import { builtinWallpapers, loadUserWallpapers, parseArt, renderWallpaper } from "../src/ui/wallpapers"

test("built-in wallpapers parse and fill any area exactly", () => {
  for (const wp of builtinWallpapers) {
    const out = renderWallpaper(wp, 57, 13).split("\n")
    expect(out).toHaveLength(13)
    for (const line of out) expect(Bun.stringWidth(line)).toBe(57)
    expect(out.join("")).not.toContain("\\u")
  }
})

test("ANSI colors are stripped and big art is centered, not tiled", () => {
  const big = Array.from({ length: 20 }, (_, i) => `\x1b[31m${String(i % 10).repeat(60)}\x1b[0m`).join("\n")
  const wp = parseArt("photo", big, "user")!
  expect(wp.fit).toBe("center")
  expect(wp.width).toBe(60)
  const out = renderWallpaper(wp, 80, 30).split("\n")
  expect(out[0]!.trim()).toBe("") // centered vertically: blank rows above
  expect(out[5]!.indexOf("0")).toBe(10) // centered horizontally
})

test("art wider than the area is cropped from both sides", () => {
  const wp = parseArt("wide", "abcdefghij".repeat(10) + "\n" + "x".repeat(100), "user", "center")!
  const out = renderWallpaper(wp, 20, 2).split("\n")
  expect(out[0]).toBe("abcdefghij".repeat(10).slice(40, 60))
})

test("user wallpapers load from a folder of .txt files", () => {
  const dir = mkdtempSync(join(tmpdir(), "wp-"))
  writeFileSync(join(dir, "cat.txt"), " /\\_/\\\n( o.o )\n > ^ <\n")
  writeFileSync(join(dir, "empty.txt"), "\n\n")
  writeFileSync(join(dir, "notes.md"), "ignored")
  const { wallpapers, warnings } = loadUserWallpapers(dir)
  expect(wallpapers.map((w) => [w.name, w.fit])).toEqual([["cat", "tile"]])
  expect(warnings).toEqual(["wallpaper empty.txt is empty"])
  expect(loadUserWallpapers(join(dir, "missing"))).toEqual({ wallpapers: [], warnings: [] })
})

test("saved preferences override config defaults but ignore junk", () => {
  const defaults = { sidebarVisible: true, sidebarWidth: 34, messageLayout: "list" as const, wallpaper: "doodles", archive: "collapsed" as const }
  expect(mergePrefs(defaults, { sidebarVisible: false, sidebarWidth: 50, messageLayout: "bubbles", wallpaper: "cat" })).toEqual({
    sidebarVisible: false,
    sidebarWidth: 50,
    messageLayout: "bubbles",
    wallpaper: "cat",
    archive: "collapsed",
  })
  expect(mergePrefs(defaults, { sidebarWidth: 3, messageLayout: "cards", wallpaper: 7 })).toEqual(defaults)
  expect(mergePrefs(defaults, "garbage")).toEqual(defaults)
})