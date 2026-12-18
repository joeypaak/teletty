import { expect, test } from "bun:test"
import { defaultConfig, parseConfig } from "../src/config/config"
import { mergePrefs } from "../src/state/prefs"
import { resolveBindings } from "../src/ui/keys"
import { builtinThemes, resolveTheme } from "../src/ui/theme"

test("empty config gives defaults", () => {
  expect(parseConfig({})).toEqual({ config: defaultConfig(), warnings: [] })
})

test("valid settings are applied", () => {
  const doc = Bun.TOML.parse(`
theme = "mine"
[layout]
chat_list_width = 40
[chat_list]
archive = "hidden"
[media]
images = "cards"
cache_limit_mb = 2048
[keys]
"chat.next" = ["ctrl+n", "alt+j"]
"app.help" = "none"
[themes.mine]
base = "light"
accent = "#ff0000"
`)
  const { config, warnings } = parseConfig(doc)
  expect(warnings).toEqual([])
  expect(config.layout.chatListWidth).toBe(40)
  expect(config.chatList.archive).toBe("hidden")
  expect(config.media).toEqual({ images: "cards", cacheLimitMb: 2048 })
  expect(config.keys).toEqual({ "chat.next": ["ctrl+n", "alt+j"], "app.help": [] })
  expect(config.themes.mine).toEqual({ base: "light", colors: { accent: "#ff0000" } })
})

test("bad values become warnings and keep defaults", () => {
  const { config, warnings } = parseConfig({ layout: { chat_list_width: 5, foo: 1 }, chat_list: { archive: "gone" }, bogus: true })
  expect(config.layout.chatListWidth).toBe(34)
  expect(config.chatList.archive).toBe("collapsed")
  expect(warnings).toHaveLength(4)
})

test("key overrides replace defaults; unknown commands warn", () => {
  const { keys, warnings } = resolveBindings({ "chat.next": ["ctrl+n"], "nope.cmd": ["x"] })
  expect(keys["chat.next"]).toEqual(["ctrl+n"])
  expect(keys["chat.prev"]).toEqual(["alt+up", "ctrl+shift+tab"])
  expect(warnings).toEqual(["config: keys.nope.cmd is not a known command"])
})

test("theme follows the terminal in auto mode", () => {
  expect(resolveTheme({ theme: "auto", themes: {} }, "light").theme).toBe(builtinThemes.light)
  expect(resolveTheme({ theme: "auto", themes: {} }, null).theme).toBe(builtinThemes.dark)
})

test("custom themes extend a built-in one", () => {
  const { theme, warning } = resolveTheme({ theme: "mine", themes: { mine: { base: "light", colors: { accent: "#ff0000", nope: "#000000" } } } }, "dark")
  expect(theme.accent).toBe("#ff0000")
  expect(theme.bg).toBe(builtinThemes.light.bg)
  expect(warning).toContain("nope")
})

test("missing theme falls back with a warning", () => {
  const { theme, warning } = resolveTheme({ theme: "ghost", themes: {} }, "light")
  expect(theme).toBe(builtinThemes.light)
  expect(warning).toContain("ghost")
})
test("the color schemes work as presets and custom theme bases", () => {
  for (const name of ["nord", "everforest", "dracula", "one-dark", "github", "synthwave-84"] as const) {
    const { config, warnings } = parseConfig({ theme: name, themes: { mine: { base: name, accent: "#123456" } } })
    expect(warnings).toEqual([])
    expect(resolveTheme(config, "light").theme).toBe(builtinThemes[name])
    expect(resolveTheme({ ...config, theme: "mine" }, null).theme).toEqual({
      ...builtinThemes[name], name: "mine", accent: "#123456",
    })
  }
})

test("an existing custom nord palette takes precedence over the new preset", () => {
  const { config } = parseConfig({ theme: "nord", themes: { nord: { base: "light", accent: "#abcdef" } } })
  expect(resolveTheme(config, null).theme).toMatchObject({ bg: builtinThemes.light.bg, accent: "#abcdef" })
})

test("chat.syntax_highlighting accepts off, bundled and extended and warns otherwise", () => {
  expect(defaultConfig().chat.syntax).toBe("bundled")
  for (const mode of ["off", "bundled", "extended"] as const) {
    const { config, warnings } = parseConfig({ chat: { syntax_highlighting: mode } })
    expect(warnings).toEqual([])
    expect(config.chat.syntax).toBe(mode)
  }
  const bad = parseConfig({ chat: { syntax_highlighting: "shiki" } })
  expect(bad.config.chat.syntax).toBe("bundled")
  expect(bad.warnings).toHaveLength(1)
  expect(bad.warnings[0]).toContain("chat.syntax_highlighting")
})

test("saved preferences override config defaults but ignore junk", () => {
  const defaults = { sidebarVisible: true, sidebarWidth: 34, messageLayout: "list" as const, archive: "collapsed" as const }
  expect(mergePrefs(defaults, { sidebarVisible: false, sidebarWidth: 50, messageLayout: "bubbles" })).toEqual({
    sidebarVisible: false,
    sidebarWidth: 50,
    messageLayout: "bubbles",
    archive: "collapsed",
  })
  expect(mergePrefs(defaults, { sidebarWidth: 3, messageLayout: "cards" })).toEqual(defaults)
  expect(mergePrefs(defaults, "garbage")).toEqual(defaults)
})