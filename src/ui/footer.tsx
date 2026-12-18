import { formatKey, type CommandName } from "./keys"
import { useTheme } from "./theme"

export function Footer(props: { keys: Record<CommandName, string[]>; account?: string }) {
  const theme = useTheme()
  const key = (cmd: CommandName) => (props.keys[cmd][0] ? formatKey(props.keys[cmd][0]) : undefined)
  const hints = () => {
    const prev = key("chat.prev")
    const next = key("chat.next")
    const chats = prev && next ? `${prev} ${next} chats` : undefined
    const help = key("app.help") && `${key("app.help")} shortcuts`
    const quit = key("app.quit") && `${key("app.quit")} quit`
    return [chats, help, quit].filter(Boolean).join(" · ")
  }
  return (
    <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1} paddingRight={1}>
      <text fg={theme().accent} flexGrow={1}>
        {`teletty${props.account ? ` · ${props.account}` : ""}`}
      </text>
      <text fg={theme().muted}>{hints()}</text>
    </box>
  )
}