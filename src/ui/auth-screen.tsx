import { registerQRCode } from "@opentui/qrcode/solid"
import { useTerminalDimensions } from "@opentui/solid"
import { createEffect, createSignal, Match, Show, Switch, type JSX } from "solid-js"
import type { AppStore } from "../state/store"
import type { AuthState, CodeDelivery, ConnectionState } from "../telegram/types"
import { barBorder } from "./borders"
import { HeaderButton } from "./chat-view"
import { SecretInput } from "./secret-input"
import { useTheme } from "./theme"

registerQRCode() // adds <qr_code> to Solid's JSX; idempotent

const connectionText: Record<ConnectionState, string> = {
  waitingForNetwork: "Waiting for network…",
  connectingToProxy: "Connecting to proxy…",
  connecting: "Connecting to Telegram…",
  updating: "Updating…",
  ready: "",
}

/** TDLib error codes → what to tell the user. */
export function friendlyAuthError(raw: string): string {
  const wait = raw.match(/FLOOD_WAIT_(\d+)|retry after (\d+)/i)
  if (wait) {
    const minutes = Math.ceil(Number(wait[1] ?? wait[2]) / 60)
    return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`
  }
  const known: [RegExp, string][] = [
    [/PHONE_NUMBER_INVALID/, "That number isn't valid. Include the country code, like +44 7700 900123."],
    [/PHONE_NUMBER_BANNED/, "This phone number is banned from Telegram."],
    [/PHONE_CODE_INVALID/, "That code is wrong. Check it and try again."],
    [/PHONE_CODE_EXPIRED/, "The code expired. Go back and request a new one."],
    [/PASSWORD_HASH_INVALID/, "Wrong password."],
    [/FIRSTNAME_INVALID/, "Enter a first name."],
  ]
  return known.find(([re]) => re.test(raw))?.[1] ?? raw
}

const codeWhere: Record<CodeDelivery, (phone: string) => string> = {
  app: () => "We sent a code to Telegram on your other device.",
  sms: (phone) => `We sent a code by SMS to ${phone}.`,
  call: (phone) => `You'll get a call on ${phone} with the code.`,
  fragment: (phone) => `Enter the code from fragment.com for ${phone}.`,
}

/** One labelled input with the accent bar, like the message box. */
function Field(props: { label: string; children: JSX.Element }) {
  const theme = useTheme()
  return (
    <box flexDirection="column">
      <text fg={theme().muted}>{props.label}</text>
      <box border={["left"]} customBorderChars={barBorder} borderColor={theme().accent} backgroundColor={theme().input} paddingLeft={1} paddingRight={1}>
        {props.children}
      </box>
    </box>
  )
}

function TextField(props: { focused: boolean; placeholder?: string; onSubmit: (v: string) => void; onInput?: (v: string) => void }) {
  const theme = useTheme()
  return (
    <input
      focused={props.focused}
      placeholder={props.placeholder}
      backgroundColor={theme().input}
      focusedBackgroundColor={theme().input}
      textColor={theme().text}
      focusedTextColor={theme().text}
      placeholderColor={theme().faint}
      cursorColor={theme().accent}
      onInput={props.onInput}
      onSubmit={props.onSubmit}
    />
  )
}

/**
 * Login inside the TUI (docs/PLAN.md, Q8). QR code first; phone number, code and
 * two-step password as the fallback; sign-up for new numbers.
 */
export function AuthScreen(props: { store: AppStore; focused: boolean }) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const { tg, actions } = props.store
  const auth = () => tg.auth
  // The QR code is about 37×19 cells: steps go beside it when there's room, the logo only in tall windows.
  const showLogo = () => dims().height >= (auth().kind === "waitQr" ? 32 : 20)
  const qrSideBySide = () => dims().width >= 90
  const [usePhone, setUsePhone] = createSignal(false)
  const [changingNumber, setChangingNumber] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const [qrAsked, setQrAsked] = createSignal(false)

  /** Run one login step; its error (if any) shows under the form. */
  const step = async (fn: () => Promise<string | undefined>) => {
    if (busy()) return
    setBusy(true)
    setError(undefined)
    const e = await fn()
    setBusy(false)
    if (e) setError(friendlyAuthError(e))
  }

  // QR is the default: ask for a code as soon as TDLib wants a phone number.
  createEffect(() => {
    if (auth().kind === "waitPhone" && !usePhone() && !qrAsked()) {
      setQrAsked(true)
      void step(actions.requestQrLogin)
    }
  })
  // A new step clears the previous step's error.
  createEffect(() => {
    auth().kind
    setError(undefined)
  })

  const toPhone = () => {
    setUsePhone(true)
    if (auth().kind === "waitQr") void step(actions.cancelQrLogin)
  }
  const toQr = () => {
    setUsePhone(false)
    setChangingNumber(false)
    setQrAsked(false) // the effect asks again
  }

  const [first, setFirst] = createSignal("")
  const [nameField, setNameField] = createSignal<"first" | "last">("first")
  const showPhoneForm = () => (auth().kind === "waitPhone" && usePhone()) || (auth().kind === "waitCode" && changingNumber())

  const phoneForm = () => (
    <box flexDirection="column" gap={1}>
      <text fg={theme().text}>
        <b>Log in with your phone number</b>
      </text>
      <Field label="Phone number, with the country code">
        <TextField
          focused={props.focused}
          placeholder="+44 7700 900123"
          onSubmit={(v) =>
            void step(async () => {
              const e = await actions.submitPhone(v)
              if (!e) setChangingNumber(false)
              return e
            })
          }
        />
      </Field>
      <box flexDirection="row">
        <HeaderButton label="Log in with a QR code instead" onClick={toQr} />
      </box>
    </box>
  )

  return (
    <box flexGrow={1} height="100%" alignItems="center" justifyContent="center" flexDirection="column" backgroundColor={theme().bg}>
      <Show when={showLogo()} fallback={<text fg={theme().accent}>teletty · Telegram in your terminal</text>}>
        <ascii_font text="teletty" font="tiny" color={theme().accent} />
        <text fg={theme().muted}>Telegram in your terminal</text>
      </Show>
      <box marginTop={1} width={Math.min(dims().width - 4, auth().kind === "waitQr" && qrSideBySide() ? 88 : 64)} flexDirection="column" backgroundColor={theme().surface} paddingLeft={3} paddingRight={3} paddingTop={1} paddingBottom={1}>
        <Switch>
          <Match when={showPhoneForm()}>{phoneForm()}</Match>
          <Match when={auth().kind === "loading" || (auth().kind === "waitPhone" && !usePhone())}>
            <text fg={theme().muted}>{auth().kind === "loading" ? "Starting…" : "Preparing a QR code…"}</text>
            <Show when={error()}>
              <box flexDirection="row" marginTop={1}>
                <HeaderButton label="Try again" onClick={toQr} />
                <HeaderButton label="Use a phone number" onClick={toPhone} />
              </box>
            </Show>
          </Match>
          <Match when={auth().kind === "waitQr" && (auth() as AuthState & { kind: "waitQr" })}>
            {(qr: () => AuthState & { kind: "waitQr" }) => (
              <box flexDirection={qrSideBySide() ? "row" : "column"} alignItems="center" gap={qrSideBySide() ? 3 : 0}>
                <qr_code content={qr().link} foregroundColor={theme().qrDark} backgroundColor={theme().qrLight} flexShrink={0} />
                <box flexDirection="column" gap={1} flexShrink={1}>
                  <text fg={theme().text}>
                    <b>Scan to log in</b>
                  </text>
                  <box flexDirection="column">
                    <text fg={theme().muted}>1. Open Telegram on your phone</text>
                    <text fg={theme().muted}>2. Go to Settings → Devices → Link Desktop Device</text>
                    <text fg={theme().muted}>3. Point your phone at this code</text>
                  </box>
                  <box flexDirection="row">
                    <HeaderButton label="Log in with phone number" onClick={toPhone} />
                  </box>
                </box>
              </box>
            )}
          </Match>
          <Match when={auth().kind === "waitCode" && (auth() as AuthState & { kind: "waitCode" })}>
            {(s: () => AuthState & { kind: "waitCode" }) => (
              <box flexDirection="column" gap={1}>
                <text fg={theme().text}>
                  <b>Enter the code</b>
                </text>
                <text fg={theme().muted}>{codeWhere[s().via](s().phone)}</text>
                <Field label="Code">
                  <TextField focused={props.focused} placeholder="12345" onSubmit={(v) => void step(() => actions.submitCode(v))} />
                </Field>
                <box flexDirection="row">
                  <HeaderButton label="← Wrong number?" onClick={() => setChangingNumber(true)} />
                </box>
              </box>
            )}
          </Match>
          <Match when={auth().kind === "waitPassword" && (auth() as AuthState & { kind: "waitPassword" })}>
            {(s: () => AuthState & { kind: "waitPassword" }) => (
              <box flexDirection="column" gap={1}>
                <text fg={theme().text}>
                  <b>Two-step verification</b>
                </text>
                <text fg={theme().muted}>Your account is protected with an extra password.</text>
                <Field label={s().hint ? `Password (hint: ${s().hint})` : "Password"}>
                  <SecretInput focused={props.focused} placeholder="Your password" onSubmit={(v) => void step(() => actions.submitPassword(v))} />
                </Field>
              </box>
            )}
          </Match>
          <Match when={auth().kind === "waitRegistration"}>
            <box flexDirection="column" gap={1}>
              <text fg={theme().text}>
                <b>New to Telegram? Pick your name</b>
              </text>
              <Field label="First name">
                <TextField
                  focused={props.focused && nameField() === "first"}
                  onInput={setFirst}
                  onSubmit={() => setNameField("last")}
                />
              </Field>
              <Field label="Last name (optional) · Enter to sign up">
                <TextField focused={props.focused && nameField() === "last"} onSubmit={(last) => void step(() => actions.register(first(), last))} />
              </Field>
            </box>
          </Match>
          <Match when={auth().kind === "waitOther" && (auth() as AuthState & { kind: "waitOther" })}>
            {(s: () => AuthState & { kind: "waitOther" }) => (
              <box flexDirection="column" gap={1}>
                <text fg={theme().text}>Telegram is asking for {s().label}, which teletty doesn't support yet.</text>
                <text fg={theme().muted}>Finish logging in with an official app, then start teletty again.</text>
              </box>
            )}
          </Match>
          <Match when={auth().kind === "loggingOut"}>
            <text fg={theme().muted}>Logging out…</text>
          </Match>
          <Match when={auth().kind === "closed"}>
            <text fg={theme().muted}>Telegram session closed.</text>
          </Match>
        </Switch>
        <Show when={error()}>
          <text fg={theme().error} marginTop={1}>
            {error()}
          </text>
        </Show>
        <Show when={busy()}>
          <text fg={theme().faint} marginTop={1}>
            Working…
          </text>
        </Show>
      </box>
      <Show when={tg.connection !== "ready" && auth().kind !== "closed"}>
        <text fg={theme().faint} marginTop={1}>
          {connectionText[tg.connection]}
        </text>
      </Show>
    </box>
  )
}
