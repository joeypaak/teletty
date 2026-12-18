import { createContext, createSignal, For, Show, useContext } from "solid-js"
import type { BotButton, Message, Poll } from "../telegram/types"
import { ellipsize, reactionGlyph } from "./format"
import { useTheme } from "./theme"
import { Menu, type MenuItem } from "./menu"

export interface Interactions {
  react: (message: Message, emoji: string) => void
  vote: (message: Message, ids: number[]) => void
  button: (message: Message, button: BotButton) => void
}
export const InteractionContext = createContext<Interactions>()

export const canVote = (p: Poll) => !p.closed && !p.restricted && (p.revote || !p.options.some(o => o.chosen))

/** Inline choices and the keyboard dialog share the same voting rules. */
export function PollChoices(props: { poll: Poll; submit: (ids: number[]) => void; close?: () => void }) {
  const theme = useTheme()
  const p = props.poll
  const [selected, setSelected] = createSignal(p.options.flatMap((o,i) => o.chosen ? [i] : []))
  const voted = p.options.some(o => o.chosen)
  const send = (ids: number[]) => {
    props.close?.()
    props.submit(ids)
  }
  const choices = (): MenuItem[] => {
    const order = p.order?.length ? p.order : p.options.map((_, i) => i)
    const rows = order.map(i => {
      const o = p.options[i]!
      const prefix = o.correct ? "✓" : selected().includes(i) ? "●" : "○"
      const result = (p.resultsVisible ?? (voted || p.closed)) ? `  ${p.total ? Math.round(100 * o.count / p.total) : 0}%` : ""
      return {
        label: `${prefix} ${o.text}${result}`,
        run: () => {
          if (!canVote(p)) return
          if (!p.multiple) return send([i])
          setSelected(ids => ids.includes(i) ? ids.filter(id => id !== i) : [...ids, i])
        },
      }
    })
    if (canVote(p) && p.multiple) rows.push({ label: "Submit vote", run: () => { if (selected().length) send(selected()) } })
    if (canVote(p) && voted) rows.push({ label: "Retract vote", run: () => send([]) })
    return rows
  }
  return (
    <box flexDirection="column">
      <text fg={theme().muted}>{[p.anonymous ? "Anonymous" : "Public", p.quiz ? "quiz" : "poll", p.closed ? "· Closed" : p.restricted ? "· Voting restricted" : p.multiple ? "· Choose several" : ""].join(" ")}</text>
      <Show when={props.close} fallback={
        <For each={choices()}>{row => (
          <text fg={canVote(p) ? theme().accent : theme().text} onMouseDown={e => {
            if (e.button === 0) { e.stopPropagation(); row.run() }
          }}>{row.label}</text>
        )}</For>
      }>
        <Menu items={choices()} onClose={() => {}} />
      </Show>
      <text fg={theme().muted}>{`${p.total} ${p.total === 1 ? "voter" : "voters"}`}</text>
      <Show when={p.explanation}><text fg={theme().text}>{p.explanation}</text></Show>
    </box>
  )
}

export function MessageExtras(props: { message: Message; width: number }) {
  const theme = useTheme()
  const actions = useContext(InteractionContext)!
  const poll = () => {
    const c = props.message.content
    return c.kind === "poll" ? c.poll : undefined
  }
  return (
    <>
      <Show when={poll()} keyed>{(p: Poll) => <PollChoices poll={p} submit={ids => actions.vote(props.message, ids)} />}</Show>
      <For each={props.message.buttons}>{row => (
        <box flexDirection="row" gap={1} flexWrap="wrap">
          <For each={row}>{b => (
            <box backgroundColor={theme().surfaceHigh} paddingLeft={1} paddingRight={1} onMouseDown={e => {
              if (e.button === 0) { e.stopPropagation(); actions.button(props.message, b) }
            }}>
              <text fg={b.kind === "unsupported" ? theme().faint : theme().accent}>{ellipsize(b.text + (b.kind === "url" ? " ↗" : ""), props.width - 2)}</text>
            </box>
          )}</For>
        </box>
      )}</For>
      <Show when={props.message.reactions?.length}>
        <box flexDirection="row" gap={1} flexWrap="wrap">
          <For each={props.message.reactions}>{r => (
            <text bg={r.chosen ? theme().selectedBg : theme().surfaceHigh} fg={r.chosen ? theme().selectedText : theme().accent}
              onMouseDown={e => { if (e.button === 0) { e.stopPropagation(); actions.react(props.message, r.emoji) } }}>
              {` ${reactionGlyph(r.emoji)} ${r.count} `}
            </text>
          )}</For>
        </box>
      </Show>
    </>
  )
}

export function QuickReactions(props: { emojis: string[]; choose: (emoji: string) => void; more: () => void }) {
  const theme = useTheme()
  return (
    <Show when={props.emojis.length}>
      <box flexDirection="row" gap={1} paddingLeft={2} marginBottom={1} flexWrap="wrap">
        <For each={props.emojis.slice(0,5)}>{emoji => (
          <text minWidth={2} flexShrink={0} wrapMode="none" onMouseDown={e => { if (e.button === 0) props.choose(emoji) }}>{reactionGlyph(emoji)}</text>
        )}</For>
        <text fg={theme().accent} onMouseDown={e => { if (e.button === 0) props.more() }}>More…</text>
      </box>
    </Show>
  )
}