import { createSignal, For, Show } from "solid-js"
import { listKey, sameList } from "../state/reducer"
import type { ChatListRef, Folder } from "../telegram/types"
import { useTheme } from "./theme"

export interface Tab {
  list: ChatListRef
  title: string
}

/** "All chats" followed by the user's folders, in Telegram's order. */
export const folderTabs = (folders: Folder[]): Tab[] => [
  { list: { kind: "main" }, title: "All chats" },
  ...folders.map((f): Tab => ({ list: { kind: "folder", id: f.id }, title: f.title })),
]

/** Tabs sized to their names with unread badges. Scrolls sideways when they don't fit. */
export function FolderTabs(props: { tabs: Tab[]; current: ChatListRef; unread: Record<string, number>; onSelect: (list: ChatListRef) => void }) {
  const theme = useTheme()
  return (
    <scrollbox
      height={1}
      flexShrink={0}
      scrollX
      scrollY={false}
      paddingLeft={1}
      paddingRight={1}
      scrollbarOptions={{ visible: false }}
      contentOptions={{ flexDirection: "row" }}
    >
      <For each={props.tabs}>
        {(tab) => {
          const [hover, setHover] = createSignal(false)
          const active = () => sameList(tab.list, props.current)
          const unread = () => props.unread[listKey(tab.list)] ?? 0
          return (
            <box
              flexDirection="row"
              flexShrink={0}
              gap={1}
              paddingLeft={1}
              paddingRight={1}
              backgroundColor={active() ? theme().surfaceHigh : hover() ? theme().buttonHover : undefined}
              onMouseOver={() => setHover(true)}
              onMouseOut={() => setHover(false)}
              onMouseDown={() => props.onSelect(tab.list)}
            >
              <text fg={active() ? theme().accent : theme().muted} wrapMode="none">
                {active() ? <b>{tab.title}</b> : tab.title}
              </text>
              <Show when={unread() > 0}>
                <text fg={theme().unreadBadgeText} bg={theme().unreadBadge}>{` ${unread()} `}</text>
              </Show>
            </box>
          )
        }}
      </For>
    </scrollbox>
  )
}
