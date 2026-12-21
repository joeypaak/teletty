import type { ScrollBoxRenderable } from "@opentui/core"
import { useBindings } from "@opentui/keymap/solid"
import { useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createSignal, For, on, onMount, Show } from "solid-js"
import { displayName, isSelfChat, messagePreview } from "../state/selectors"
import type { AppStore } from "../state/store"
import type { UiStore } from "../state/ui"
import { links } from "../telegram/text"
import type { ChatId, ChatProfile, Media, Message, ProfileMember, SharedMediaTab, UserId } from "../telegram/types"
import { Avatar, type AvatarDisplay } from "./avatar"
import { ellipsize, fileSize, listTime } from "./format"
import { useTheme } from "./theme"

type TabId = "members" | SharedMediaTab

function ActionPill(props: { label: string; danger?: boolean; onClick: () => void }) {
  const theme = useTheme()
  const [hover, setHover] = createSignal(false)
  return (
    <box
      backgroundColor={hover() ? theme().buttonHover : theme().surface}
      paddingLeft={2}
      paddingRight={2}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseDown={(e) => {
        if (e.button === 0) {
          e.stopPropagation()
          props.onClick()
        }
      }}
    >
      <text fg={props.danger ? theme().error : theme().text}>{props.label}</text>
    </box>
  )
}

function MediaTile(props: {
  message: Message
  media: Media
  cols: number
  rows: number
  store: AppStore
  onOpen?: (m: Message, media: Media) => void
}) {
  const theme = useTheme()
  const { tg, actions } = props.store
  const m = () => props.media
  const [revealed, setRevealed] = createSignal(false)
  const hidden = () => !!m().spoiler && !revealed()

  createEffect(() => {
    if (hidden()) return
    const p = m().preview
    if (p) actions.downloadFile(p.file.id, 8)
    else if (m().kind === "photo") actions.downloadFile(m().file.id, 8)
  })

  const source = (): string | Buffer | undefined => {
    if (hidden()) return undefined
    const p = m().preview ? tg.files[m().preview!.file.id] : m().kind === "photo" ? tg.files[m().file.id] : undefined
    if (p?.done && p.path) return p.path
    return m().minithumbnail ? Buffer.from(m().minithumbnail!, "base64") : undefined
  }

  return (
    <box
      width={props.cols}
      height={props.rows}
      flexShrink={0}
      onMouseDown={(e) => {
        if (e.button !== 0) return
        e.stopPropagation()
        if (hidden()) setRevealed(true)
        else props.onOpen?.(props.message, m())
      }}
    >
      <Show
        when={source()}
        fallback={
          <box width={props.cols} height={props.rows} flexShrink={0} backgroundColor={theme().surfaceHigh} alignItems="center" justifyContent="center">
            <text fg={theme().muted}>{hidden() ? "•••" : m().kind === "video" ? "▶" : m().kind === "animation" ? "GIF" : "IMG"}</text>
          </box>
        }
      >
        {(src: () => string | Buffer) => <image source={src()} fit="cover" width={props.cols} height={props.rows} />}
      </Show>
    </box>
  )
}

/**
 * Telegram-style profile / chat info sheet opened by clicking the chat header's
 * avatar/name, a message sender, or pressing Alt+I.
 */
export function ProfileSheet(props: {
  chatId?: ChatId
  userId?: UserId
  store: AppStore
  ui: UiStore
  avatars: AvatarDisplay
  images: boolean
  width: number
  onSearch?: () => void
  onCopy: (text: string, label: string) => void
  onOpenUser: (userId: UserId) => void
  /** `shared` is the Media tab's list (newest first), for going through it in the viewer. */
  onOpenMedia?: (m: Message, media: Media, shared?: readonly Message[]) => void
  onOpenProfilePhotos?: (profile: ChatProfile, startIndex?: number) => void
  onOpenLink?: (url: string) => void
  onJump?: (chatId: ChatId, messageId: number) => void
  onLeave?: () => void
}) {
  const theme = useTheme()
  const dims = useTerminalDimensions()
  const { tg, actions } = props.store

  const [profile, setProfile] = createSignal<ChatProfile>()
  const [loading, setLoading] = createSignal(true)
  const [confirmLeave, setConfirmLeave] = createSignal(false)
  const [tab, setTab] = createSignal<TabId>("media")
  const [items, setItems] = createSignal<Message[]>([])
  const [loadingTab, setLoadingTab] = createSignal(false)
  const depth = props.ui.overlays().length
  let scroll: ScrollBoxRenderable | undefined

  const chat = () => (props.chatId !== undefined ? tg.chats[props.chatId] : undefined)
  const isSelf = () => {
    const c = chat()
    return c ? isSelfChat(tg, c) : props.chatId !== undefined && tg.meId !== undefined && props.chatId === tg.meId
  }

  const tabs = createMemo((): { id: TabId; label: string }[] => {
    const p = profile()
    if (!p) return []
    const out: { id: TabId; label: string }[] = []
    if (p.members && p.members.length > 0) out.push({ id: "members", label: "Members" })
    if (props.chatId !== undefined) {
      out.push({ id: "media", label: "Media" }, { id: "links", label: "Links" }, { id: "files", label: "Files" })
    }
    return out
  })

  onMount(() => {
    const load = props.chatId !== undefined ? actions.chatProfile(props.chatId) : props.userId !== undefined ? actions.userProfile(props.userId) : Promise.resolve(undefined)
    void load.then((p) => {
      setProfile(p)
      setLoading(false)
      if (p?.members && p.members.length > 0) setTab("members")
      else setTab("media")
    })
  })

  createEffect(
    on([tab, () => props.chatId, profile], ([t, cid, p]) => {
      if (scroll && !scroll.isDestroyed) scroll.scrollTo(0)
      if (!p || cid === undefined || t === "members") return
      setLoadingTab(true)
      void actions.sharedMedia(cid, t).then((list) => {
        if (tab() === t) {
          setItems(list)
          setLoadingTab(false)
        }
      })
    }),
  )

  const cycleTab = (delta: number) => {
    const list = tabs()
    if (list.length <= 1) return
    const i = list.findIndex((t) => t.id === tab())
    const next = list[(Math.max(0, i) + delta + list.length) % list.length]!
    setTab(next.id)
  }

  const scrollBy = (delta: number) => {
    if (!scroll || scroll.isDestroyed) return
    scroll.scrollTo(Math.max(0, scroll.scrollTop + delta))
  }

  useBindings(() => ({
    commands: [
      { name: "profile.prevTab", run: () => cycleTab(-1) },
      { name: "profile.nextTab", run: () => cycleTab(1) },
      { name: "profile.up", run: () => scrollBy(-2) },
      { name: "profile.down", run: () => scrollBy(2) },
      {
        name: "profile.photo",
        run: () => {
          const p = profile()
          if (p?.photos?.length) props.onOpenProfilePhotos?.(p, 0)
        },
      },
    ],
    bindings: props.ui.overlays().length === depth ? [
      { key: "left", cmd: "profile.prevTab" },
      { key: "right", cmd: "profile.nextTab" },
      { key: "tab", cmd: "profile.nextTab" },
      { key: "up", cmd: "profile.up" },
      { key: "down", cmd: "profile.down" },
      { key: "o", cmd: "profile.photo" },
    ] : [],
  }))

  const shareText = (p: ChatProfile) => (p.username ? `@${p.username}` : p.inviteLink)
  const shareUrl = (p: ChatProfile) => (p.username ? `https://t.me/${p.username}` : p.inviteLink)
  const hasInfoCard = (p: ChatProfile) => !!(p.bio || p.username || p.inviteLink || p.phone)
  const heroPhoto = (p: ChatProfile) => {
    const first = p.photos?.[0]?.media
    if (first) return { fileId: first.file.id, minithumbnail: first.minithumbnail ?? p.photo?.minithumbnail }
    return p.photo
  }
  const listHeight = () => {
    const p = profile()
    if (tab() !== "members" && !loadingTab() && items().length === 0) return 2
    const overhead = (p && hasInfoCard(p) ? 25 : 18) + (props.avatars !== "off" ? 6 : 0)
    return Math.max(4, Math.min(10, dims().height - overhead))
  }
  // Compact square tiles (10×5 cells ≈ 1:1 visual aspect) laid out in a gallery grid.
  const thumbCols = 10
  const thumbRows = 5
  const galleryCols = () => Math.max(2, Math.floor((props.width - 3) / (thumbCols + 1)))
  const mediaRows = createMemo(() => {
    const list = items().filter((m): m is Message & { content: { kind: "media"; media: Media } } => m.content.kind === "media")
    const cols = galleryCols()
    const rows: (Message & { content: { kind: "media"; media: Media } })[][] = []
    for (let i = 0; i < list.length; i += cols) rows.push(list.slice(i, i + cols))
    return rows
  })

  return (
    <Show when={!loading() && profile()} fallback={<text fg={theme().muted}>Loading profile…</text>}>
      {(p: () => ChatProfile) => (
        <box flexDirection="column" gap={1}>
          {/* Hero: centered big avatar (clickable to view history), title, subtitle */}
          <box flexDirection="column" alignItems="center" gap={0}>
            <Show when={props.avatars !== "off"}>
              <box
                paddingBottom={1}
                onMouseDown={(e) => {
                  if (e.button === 0 && p().photos?.length) {
                    e.stopPropagation()
                    props.onOpenProfilePhotos?.(p(), 0)
                  }
                }}
              >
                <Avatar
                  id={p().userId ?? p().chatId ?? 0}
                  title={p().title}
                  photo={heroPhoto(p())}
                  tg={tg}
                  display={props.avatars}
                  onNeedFile={actions.downloadFile}
                  width={16}
                  height={8}
                />
              </box>
            </Show>
            <text fg={theme().text}>
              <b>{ellipsize(p().title, props.width - 6)}</b>
              <Show when={p().verified}>
                <span style={{ fg: theme().accent }}>{" ✓"}</span>
              </Show>
            </text>
            <Show when={p().subtitle}>
              <text fg={p().subtitle === "online" ? theme().accent : theme().muted}>{p().subtitle}</text>
            </Show>
          </box>

          {/* Action pills */}
          <Show when={!confirmLeave()} fallback={
            <box flexDirection="row" justifyContent="center" gap={2} alignItems="center">
              <text fg={theme().muted}>Leave this {p().kind === "channel" ? "channel" : "group"}?</text>
              <ActionPill label="Leave" danger onClick={() => { setConfirmLeave(false); props.onLeave?.() }} />
              <ActionPill label="Cancel" onClick={() => setConfirmLeave(false)} />
            </box>
          }>
            <box flexDirection="row" justifyContent="center" gap={1}>
              <Show when={props.chatId !== undefined && !isSelf()}>
                <ActionPill
                  label={chat()?.muted ? "Unmute" : "Mute"}
                  onClick={() => void actions.muteChat(props.chatId!, !chat()?.muted)}
                />
              </Show>
              <Show when={props.chatId !== undefined && props.onSearch}>
                <ActionPill label="Search" onClick={() => props.onSearch?.()} />
              </Show>
              <Show when={shareUrl(p())}>
                {(url: () => string) => (
                  <ActionPill label="Share link" onClick={() => props.onCopy(url(), "Link copied")} />
                )}
              </Show>
              <Show when={p().canLeave && props.onLeave}>
                <ActionPill label="Leave" danger onClick={() => setConfirmLeave(true)} />
              </Show>
            </box>
          </Show>

          {/* Info card: bio, username/share link, phone */}
          <Show when={hasInfoCard(p())}>
            <box flexDirection="column" flexShrink={0} gap={1} backgroundColor={theme().surface} paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1}>
              <Show when={p().bio}>
                {(bio: () => string) => (
                  <box flexDirection="column">
                    <text fg={theme().muted}>info</text>
                    <text fg={theme().text} wrapMode="word">{bio()}</text>
                  </box>
                )}
              </Show>
              <Show when={shareText(p())}>
                {(handle: () => string) => (
                  <box
                    flexDirection="column"
                    onMouseDown={(e) => {
                      if (e.button === 0) {
                        e.stopPropagation()
                        const url = shareUrl(p())
                        if (url) props.onCopy(url, "Link copied")
                      }
                    }}
                  >
                    <text fg={theme().muted}>share link</text>
                    <text fg={theme().link}>{handle()}</text>
                  </box>
                )}
              </Show>
              <Show when={p().phone}>
                {(phone: () => string) => (
                  <box
                    flexDirection="column"
                    onMouseDown={(e) => {
                      if (e.button === 0) {
                        e.stopPropagation()
                        props.onCopy(phone(), "Phone copied")
                      }
                    }}
                  >
                    <text fg={theme().muted}>phone</text>
                    <text fg={theme().text}>{phone()}</text>
                  </box>
                )}
              </Show>
            </box>
          </Show>

          {/* Tabs: Members / Media / Links / Files */}
          <Show when={tabs().length > 0}>
            <box flexDirection="row" justifyContent="center" gap={1}>
              <For each={tabs()}>
                {(t) => {
                  const active = () => tab() === t.id
                  return (
                    <box
                      backgroundColor={active() ? theme().selectedBg : theme().surface}
                      paddingLeft={2}
                      paddingRight={2}
                      onMouseDown={(e) => {
                        if (e.button === 0) {
                          e.stopPropagation()
                          setTab(t.id)
                        }
                      }}
                    >
                      <text fg={active() ? theme().selectedText : theme().muted}>{t.label}</text>
                    </box>
                  )
                }}
              </For>
            </box>

            <box backgroundColor={theme().surface} paddingLeft={1} paddingRight={1}>
              <scrollbox
                ref={(el: ScrollBoxRenderable) => { scroll = el }}
                focusable={false}
                scrollX={false}
                height={listHeight()}
                verticalScrollbarOptions={{
                  visible: true,
                  trackOptions: { foregroundColor: theme().divider, backgroundColor: theme().surface },
                }}
                horizontalScrollbarOptions={{ visible: false }}
              >
                <Show when={tab() === "members"}>
                  <For each={p().members ?? []}>
                    {(member: ProfileMember) => (
                      <box
                        flexDirection="row"
                        gap={1}
                        paddingLeft={1}
                        paddingRight={1}
                        paddingTop={0}
                        paddingBottom={1}
                        flexShrink={0}
                        onMouseDown={(e) => {
                          if (e.button === 0) {
                            e.stopPropagation()
                            props.onOpenUser(member.userId)
                          }
                        }}
                      >
                        <Show when={props.avatars !== "off"}>
                          <Avatar
                            id={member.userId}
                            title={member.name}
                            photo={member.photo}
                            tg={tg}
                            display={props.avatars}
                            onNeedFile={actions.downloadFile}
                          />
                        </Show>
                        <box flexDirection="column" flexGrow={1} minWidth={0}>
                          <box flexDirection="row" justifyContent="space-between" gap={1}>
                            <text fg={theme().text} wrapMode="none">
                              {ellipsize(member.name, Math.max(10, props.width - 20))}
                            </text>
                            <Show when={member.role}>
                              {(role: () => string) => <text fg={theme().accent} flexShrink={0}>{role()}</text>}
                            </Show>
                          </box>
                          <text fg={member.status === "online" ? theme().accent : theme().muted} wrapMode="none">
                            {member.status ?? ""}
                          </text>
                        </box>
                      </box>
                    )}
                  </For>
                </Show>

                <Show when={tab() !== "members"}>
                  <Show when={!loadingTab()} fallback={<text fg={theme().faint}>Loading…</text>}>
                    <Show when={items().length > 0} fallback={<text fg={theme().faint}>Nothing shared yet</text>}>
                      <Show
                        when={tab() === "media" && props.images}
                        fallback={
                          <For each={items()}>
                            {(m) => {
                              const media = m.content.kind === "media" ? m.content.media : undefined
                              const ft = m.content.kind === "text" ? m.content.text : m.content.kind === "media" ? m.content.caption : undefined
                              const firstUrl = ft ? links(ft)[0] : undefined
                              const label =
                                tab() === "links"
                                  ? (firstUrl ?? messagePreview(m))
                                  : tab() === "files" && media
                                    ? `${media.fileName ?? "File"} (${fileSize(media.file.size)})`
                                    : messagePreview(m)
                              const meta = `${displayName(tg, m.sender)} · ${listTime(m.date)}`
                              return (
                                <box
                                  flexDirection="column"
                                  paddingLeft={1}
                                  paddingRight={1}
                                  paddingBottom={1}
                                  flexShrink={0}
                                  onMouseDown={(e) => {
                                    if (e.button === 0) {
                                      e.stopPropagation()
                                      if (tab() === "media" && media && props.onOpenMedia) props.onOpenMedia(m, media, items())
                                      else if (tab() === "links" && firstUrl && props.onOpenLink) props.onOpenLink(firstUrl)
                                      else if (props.chatId !== undefined && props.onJump) props.onJump(props.chatId, m.id)
                                    }
                                  }}
                                >
                                  <text fg={tab() === "links" ? theme().link : theme().text} wrapMode="none">
                                    {ellipsize(label, Math.max(12, props.width - 8))}
                                  </text>
                                  <text fg={theme().muted} wrapMode="none">{meta}</text>
                                </box>
                              )
                            }}
                          </For>
                        }
                      >
                        <box flexDirection="column" gap={1} paddingTop={1} paddingBottom={1}>
                          <For each={mediaRows()}>
                            {(row) => (
                              <box flexDirection="row" gap={1} flexShrink={0}>
                                <For each={row}>
                                  {(m) => (
                                    <MediaTile
                                      message={m}
                                      media={m.content.media}
                                      cols={thumbCols}
                                      rows={thumbRows}
                                      store={props.store}
                                      onOpen={(msg, media) => props.onOpenMedia?.(msg, media, items())}
                                    />
                                  )}
                                </For>
                              </box>
                            )}
                          </For>
                        </box>
                      </Show>
                    </Show>
                  </Show>
                </Show>
              </scrollbox>
            </box>
          </Show>
        </box>
      )}
    </Show>
  )
}
