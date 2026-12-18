import { Match, Switch } from "solid-js"
import type { AuthState } from "../telegram/types"
import { useTheme } from "./theme"

/** Shown until the account is logged in. The real login flow (QR + phone) is milestone M1. */
export function AuthScreen(props: { state: AuthState }) {
  const theme = useTheme()
  return (
    <box flexGrow={1} alignItems="center" justifyContent="center" flexDirection="column">
      <Switch
        fallback={
          <box flexDirection="column" alignItems="center">
            <text fg={theme().text}>You're not logged in yet.</text>
            <text fg={theme().muted}>In-app login (QR code or phone) arrives in milestone M1.</text>
            <text fg={theme().muted}>Until then, try the UI with: bun run demo</text>
          </box>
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
  )
}