import { For, Show } from "solid-js"
import { displayName } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { Chat } from "../telegram/types"
import { barBorder } from "./borders"
import { Composer } from "./composer"
import { chatSubtitle, clock, messageBody } from "./format"
import { formatKey, type CommandName } from "./keys"
import { useTheme } from "./theme"

/** Right pane: chat header, message history, composer and key hints. */
export function ChatView(props: { store: AppStore; focused: boolean; keys: Record<CommandName, string[]> }) {
  const theme = useTheme()
  const { tg, view } = props.store
  const chat = () => (view.selectedChatId === undefined ? undefined : tg.chats[view.selectedChatId])
  const messages = () => (view.selectedChatId === undefined ? [] : (tg.messages[view.selectedChatId] ?? []))

  const hints = () => {
    const k = (c: CommandName) => props.keys[c][0] && formatKey(props.keys[c][0])
    return [
      "Enter send",
      k("chat.prev") && k("chat.next") && `${k("chat.prev")}${k("chat.next")!.split("+").at(-1)} chats`,
      k("app.help") && `${k("app.help")} help`,
    ]
      .filter(Boolean)
      .join("   ")
  }

  return (
    <box flexGrow={1} minWidth={0} height="100%" flexDirection="column" backgroundColor={theme().bg}>
      <Show
        when={chat()}
        fallback={
          <box flexGrow={1} alignItems="center" justifyContent="center">
            <text fg={theme().muted}>Select a chat to start messaging</text>
          </box>
        }
      >
        {(c: () => Chat) => (
          <>
            <box flexShrink={0} paddingLeft={3} paddingRight={3} paddingTop={1} paddingBottom={1} flexDirection="column">
              <text fg={theme().text} wrapMode="none" truncate>
                <b>{c().title}</b>
              </text>
              <text fg={theme().muted}>{chatSubtitle(c())}</text>
            </box>

            <scrollbox
              flexGrow={1}
              stickyScroll
              stickyStart="bottom"
              paddingLeft={2}
              paddingRight={2}
              scrollbarOptions={{ visible: false }}
              contentOptions={{ minHeight: "100%", justifyContent: "flex-end" }}
            >
              <For each={messages()}>
                {(m) => (
                  <box
                    flexDirection="column"
                    marginTop={1}
                    paddingLeft={2}
                    border={["left"]}
                    customBorderChars={barBorder}
                    borderColor={m.outgoing ? theme().outgoing : theme().incoming}
                  >
                    <box flexDirection="row" gap={2}>
                      <text fg={m.outgoing ? theme().outgoing : theme().text}>
                        <b>{displayName(tg, m.sender)}</b>
                      </text>
                      <text fg={theme().faint}>{m.pending ? "sending…" : clock(m.date)}</text>
                    </box>
                    <text fg={theme().text} wrapMode="word">
                      {messageBody(m)}
                    </text>
                  </box>
                )}
              </For>
            </scrollbox>

            <box flexShrink={0} paddingLeft={2} paddingRight={2} paddingTop={1} flexDirection="column">
              <Composer store={props.store} focused={props.focused} />
              <box flexDirection="row" justifyContent="flex-end" height={1} paddingRight={1}>
                <text fg={theme().faint}>{hints()}</text>
              </box>
            </box>
          </>
        )}
      </Show>
    </box>
  )
}