import type { AppStore } from "../state/store"
import { theme } from "../theme"

export function StatusBar(props: { store: AppStore }) {
  const state = props.store.state
  const status = () =>
    state.status === "error" ? `error: ${state.error}` : state.status === "connecting" ? "connecting…" : state.account

  return (
    <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1}>
      <text fg={state.status === "error" ? theme.error : theme.accent} flexGrow={1}>
        {`teletty · ${status()}`}
      </text>
      <text fg={theme.muted}>j/k move · Tab switch · i write · q quit</text>
    </box>
  )
}