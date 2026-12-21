import type { KeyEvent, Renderable } from "@opentui/core"
import type { Keymap } from "@opentui/keymap"
import { registerBaseLayoutFallback } from "@opentui/keymap/addons/opentui"

/**
 * Shortcuts on non-Latin keyboard layouts (docs/PLAN.md, Keyboard layouts).
 *
 * Bindings name Latin keys ("alt+t"), but on a Korean, Russian or Greek layout the
 * terminal reports the letter typed (Alt+ㅅ). Two fallbacks map it back to the key:
 * 1. The physical key, when the terminal reports it (kitty keyboard protocol "alternate
 *    keys": `baseCode`). OpenTUI's own addon; it covers every layout.
 * 2. A character → key table, for terminals that don't. Korean 2-Set is built in;
 *    config.toml's [keyboard.map] adds more (like Vim's 'langmap').
 */

/** Korean 2-Set (Dubeolsik): the jamo each key types, shifted forms included. */
export const KOREAN_2SET: Readonly<Record<string, string>> = {
  ㅂ: "q", ㅃ: "q", ㅈ: "w", ㅉ: "w", ㄷ: "e", ㄸ: "e", ㄱ: "r", ㄲ: "r", ㅅ: "t", ㅆ: "t",
  ㅛ: "y", ㅕ: "u", ㅑ: "i", ㅐ: "o", ㅒ: "o", ㅔ: "p", ㅖ: "p",
  ㅁ: "a", ㄴ: "s", ㅇ: "d", ㄹ: "f", ㅎ: "g", ㅗ: "h", ㅓ: "j", ㅏ: "k", ㅣ: "l",
  ㅋ: "z", ㅌ: "x", ㅊ: "c", ㅍ: "v", ㅠ: "b", ㅜ: "n", ㅡ: "m",
  "₩": "\\", "￦": "\\",
}

export const builtinLayouts = { korean: KOREAN_2SET } as const
export type BuiltinLayout = keyof typeof builtinLayouts
export const isBuiltinLayout = (name: unknown): name is BuiltinLayout => typeof name === "string" && Object.hasOwn(builtinLayouts, name)

/** One character → key table from the built-in layouts and the user's own map (which wins). */
export function layoutTable(layouts: readonly BuiltinLayout[], map: Record<string, string> = {}): Record<string, string> {
  return Object.assign({}, ...layouts.map((l) => builtinLayouts[l]), map)
}

/**
 * The key a typed character stands for, or undefined to leave the event alone. Only used
 * when the terminal didn't say which key it was, and never for ASCII, so Latin layouts
 * (Dvorak, AZERTY) keep matching what they type.
 */
export function tableKeyName(event: { name: string; baseCode?: number }, table: Readonly<Record<string, string>>): string | undefined {
  if (event.baseCode !== undefined || event.name.length === 0 || /^[\x00-\x7f]+$/.test(event.name)) return undefined
  return table[event.name] ?? table[event.name.toLowerCase()]
}

/** Install both fallbacks. Returns a function that removes them. */
export function registerLayoutFallbacks(keymap: Keymap<Renderable, KeyEvent>, table: Readonly<Record<string, string>>): () => void {
  const offBase = registerBaseLayoutFallback(keymap)
  const offTable = keymap.appendEventMatchResolver((event, ctx) => {
    const name = tableKeyName(event, table)
    if (!name) return undefined
    return [ctx.resolveKey({ name, ctrl: event.ctrl, shift: event.shift, meta: event.meta, super: event.super ?? false, hyper: event.hyper || undefined })]
  })
  return () => {
    offTable()
    offBase()
  }
}