import { Show } from "solid-js"
import type { ConnectionState } from "../telegram/types"
import { useTheme } from "./theme"

const labels: Record<Exclude<ConnectionState, "ready">, string> = {
  waitingForNetwork: "Waiting for network…",
  connectingToProxy: "Connecting to proxy…",
  connecting: "Connecting…",
  updating: "Updating…",
}

/** One-line banner at the top while Telegram isn't fully connected (docs/PLAN.md, Q33). */
export function ConnectionBanner(props: { state: ConnectionState }) {
  const theme = useTheme()
  return (
    <Show when={props.state !== "ready" ? labels[props.state as Exclude<ConnectionState, "ready">] : undefined}>
      {(label: () => string) => (
        <box height={1} flexShrink={0} paddingLeft={1} backgroundColor={theme().panel}>
          <text fg={theme().warning}>{label()}</text>
        </box>
      )}
    </Show>
  )
}