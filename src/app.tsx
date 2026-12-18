import { useKeyboard, useRenderer } from "@opentui/solid"
import { onMount } from "solid-js"
import type { AppStore } from "./state/store"
import { theme } from "./theme"
import { ChatList } from "./ui/chat-list"
import { Composer } from "./ui/composer"
import { MessageView } from "./ui/message-view"
import { StatusBar } from "./ui/status-bar"

export function App(props: { store: AppStore; onQuit?: () => void }) {
  const { state, actions } = props.store
  const renderer = useRenderer()

  onMount(() => void actions.init())

  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") return (props.onQuit ?? (() => renderer.destroy()))()

    if (state.focus === "composer") {
      if (key.name === "escape" || key.name === "tab") actions.setFocus("chats")
      return // everything else goes to the input
    }

    switch (key.name) {
      case "q":
        return (props.onQuit ?? (() => renderer.destroy()))()
      case "j":
      case "down":
        return actions.moveSelection(1)
      case "k":
      case "up":
        return actions.moveSelection(-1)
      case "i":
      case "tab":
      case "return":
        return actions.setFocus("composer")
    }
  })

  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={theme.bg}>
      <box flexDirection="row" flexGrow={1}>
        <ChatList store={props.store} />
        <box flexDirection="column" flexGrow={1}>
          <MessageView store={props.store} />
          <Composer store={props.store} />
        </box>
      </box>
      <StatusBar store={props.store} />
    </box>
  )
}