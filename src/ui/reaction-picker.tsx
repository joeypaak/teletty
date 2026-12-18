import type { ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { useTerminalDimensions } from "@opentui/solid"
import { createSignal, For, Show } from "solid-js"
import { ellipsize, reactionGlyph } from "./format"
import { useTheme } from "./theme"

// Also identify reactions on terminals whose emoji font lacks a glyph.
const names: Readonly<Record<string, string>> = {
  "👍": "Thumbs up", "👎": "Thumbs down", "❤": "Heart", "🔥": "Fire", "🥰": "Feeling loved",
  "👏": "Clapping", "😁": "Grinning", "🤔": "Thinking", "🤯": "Mind blown", "😱": "Screaming",
  "🤬": "Swearing", "😢": "Crying", "🎉": "Party popper", "🤩": "Star-struck", "🤮": "Vomiting",
  "💩": "Poo", "🙏": "Folded hands", "👌": "OK", "🕊": "Dove", "🤡": "Clown", "🥱": "Yawning",
  "🥴": "Woozy", "😍": "Heart eyes", "🐳": "Whale", "❤‍🔥": "Heart on fire", "🌚": "New moon",
  "🌭": "Hot dog", "💯": "Hundred points", "🤣": "Rolling with laughter", "⚡": "Lightning",
  "🍌": "Banana", "🏆": "Trophy", "💔": "Broken heart", "🤨": "Raised eyebrow", "😐": "Neutral",
  "🍓": "Strawberry", "🍾": "Champagne", "💋": "Kiss", "🖕": "Middle finger", "😈": "Smiling devil",
  "😴": "Sleeping", "😭": "Sobbing", "🤓": "Nerd", "👻": "Ghost", "👨‍💻": "Technologist",
  "👀": "Eyes", "🎃": "Pumpkin", "🙈": "See no evil", "😇": "Innocent", "😨": "Fearful",
  "🤝": "Handshake", "✍": "Writing", "🤗": "Hug", "🫡": "Salute", "🎅": "Santa",
  "🎄": "Christmas tree", "☃": "Snowman", "💅": "Nail polish", "🤪": "Zany", "🗿": "Moai",
  "🆒": "Cool", "💘": "Heart with arrow", "🙉": "Hear no evil", "🦄": "Unicorn", "😘": "Blowing a kiss",
  "💊": "Pill", "🙊": "Speak no evil", "😎": "Sunglasses", "👾": "Alien", "🤷‍♂": "Man shrugging",
  "🤷": "Shrug", "🤷‍♀": "Woman shrugging", "😡": "Angry",
}

export function ReactionPicker(props: { emojis: string[]; chosen: string[]; choose: (emoji: string) => void }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const [active, setActive] = createSignal(0)
  let scroll: ScrollBoxRenderable | undefined
  // Four cells per target plus one gap. OverlayHost reserves ten columns for margins and padding.
  const columns = () => Math.max(1, Math.min(8, Math.floor((dims().width - 9) / 5)))
  const height = () => Math.max(1, Math.min(Math.ceil(props.emojis.length / columns()) * 2 - 1, dims().height - 9, 15))
  const move = (delta: number, vertical = false) => {
    const count = props.emojis.length
    const col = active() % columns()
    const rows = Math.ceil((count - col) / columns())
    const row = Math.floor(active() / columns())
    const i = vertical ? ((row + delta + rows) % rows) * columns() + col : (active() + delta + count) % count
    setActive(i)
    if (!scroll) return
    const y = Math.floor(i / columns()) * 2
    if (y < scroll.scrollTop) scroll.scrollTo(y)
    else if (y >= scroll.scrollTop + height()) scroll.scrollTo(y - height() + 1)
  }
  useBindings(() => ({
    commands: [
      { name: "reactions.left", run: () => move(-1) },
      { name: "reactions.right", run: () => move(1) },
      { name: "reactions.up", run: () => move(-1, true) },
      { name: "reactions.down", run: () => move(1, true) },
      { name: "reactions.choose", run: () => choose() },
    ],
    bindings: [
      { key: "left", cmd: "reactions.left" }, { key: "right", cmd: "reactions.right" },
      { key: "up", cmd: "reactions.up" }, { key: "down", cmd: "reactions.down" },
      { key: "return", cmd: "reactions.choose" },
    ],
  }))
  const current = () => props.emojis[active()]!
  const choose = () => props.choose(current())
  const label = () => names[current().replaceAll("\uFE0F", "")] ?? current()
  return (
    <box gap={1}>
      <scrollbox ref={scroll} height={height()} focusable={false} scrollbarOptions={{ visible: false }}>
        <box flexDirection="row" flexWrap="wrap" gap={1} width={columns() * 5 - 1}>
          <For each={props.emojis}>{(emoji, i) => (
            <box
              flexDirection="row" width={4} height={1} paddingLeft={1}
              backgroundColor={active() === i() ? theme().selectedBg : props.chosen.includes(emoji) ? theme().input : undefined}
              onMouseMove={() => setActive(i())}
              onMouseDown={e => { if (e.button === 0) props.choose(emoji) }}
            >
              <text wrapMode="none">{reactionGlyph(emoji)}</text>
              <Show when={props.chosen.includes(emoji)}><text fg={active() === i() ? theme().selectedText : theme().accent}>✓</text></Show>
            </box>
          )}</For>
        </box>
      </scrollbox>
      <box flexDirection="row" justifyContent="space-between">
        <text fg={theme().text}>{ellipsize(label(), columns() * 5 - 10)}</text>
        <text fg={theme().accent} onMouseDown={e => { if (e.button === 0) choose() }}>{props.chosen.includes(current()) ? "Remove" : "React"}</text>
      </box>
    </box>
  )
}