import { Match, Show, Switch } from "solid-js"
import type { AuthState, ConnectionState } from "../telegram/types"
import { useTheme } from "./theme"

const connectionText: Record<ConnectionState, string> = {
  waitingForNetwork: "Waiting for network…",
  connectingToProxy: "Connecting to proxy…",
  connecting: "Connecting to Telegram…",
  updating: "Updating…",
  ready: "",
}

/** Shown until the account is logged in. The real login flow (QR + phone) is milestone M1. */
export function AuthScreen(props: { state: AuthState; connection: ConnectionState }) {
  const theme = useTheme()
  return (
    <box flexGrow={1} height="100%" alignItems="center" justifyContent="center" flexDirection="column" gap={1} backgroundColor={theme().bg}>
      <ascii_font text="teletty" font="tiny" color={theme().accent} />
      <text fg={theme().muted}>Telegram in your terminal</text>
      <box marginTop={1} flexDirection="column" alignItems="center">
        <Switch
          fallback={
            <>
              <text fg={theme().text}>You're not logged in yet.</text>
              <text fg={theme().muted}>In-app login (QR code or phone) arrives in milestone M1.</text>
              <text fg={theme().muted}>Until then, try the UI with: bun run demo</text>
            </>
          }
        >
          <Match when={props.state.kind === "loading"}>
            <text fg={theme().muted}>Starting…</text>
          </Match>
          <Match when={props.state.kind === "closed" || props.state.kind === "loggingOut"}>
            <text fg={theme().muted}>Telegram session closed.</text>
          </Match>
        </Switch>
      </box>
      <Show when={props.connection !== "ready" && props.state.kind !== "closed"}>
        <text fg={theme().faint} marginTop={1}>
          {connectionText[props.connection]}
        </text>
      </Show>
    </box>
  )
}