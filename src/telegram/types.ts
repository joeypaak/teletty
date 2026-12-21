/**
 * teletty's own domain model.
 *
 * The UI and the store depend only on these types. Telegram backends (TDLib, the
 * demo source) translate their data into these shapes and push `TelegramEvent`s;
 * the store is rebuilt from those events alone (docs/PLAN.md, Q24).
 */

export type ChatId = number
export type MessageId = number
export type UserId = number

/** A small profile photo. `minithumbnail` is a tiny base64 JPEG shown while the real file downloads. */
export interface Photo {
  fileId: number
  minithumbnail?: string
}

/** A file TDLib knows about. `path` is set once it's on disk. */
export interface FileInfo {
  id: number
  path?: string
  done: boolean
  /** Size in bytes (0 if unknown) and how much of it is on disk. */
  size?: number
  downloaded?: number
  /** A download is running. */
  downloading?: boolean
}

/** A file inside a message, before anything is downloaded: TDLib's id and its size in bytes (0 if unknown). */
export interface RemoteFile {
  id: number
  size: number
}

/** A picture shown inline: a photo size or a thumbnail, with its size in pixels. */
export interface Picture {
  file: RemoteFile
  width: number
  height: number
}

/**
 * A sticker's picture. WebP stickers are drawn as they are; animated (TGS, Lottie) and video
 * (WebM) stickers can't be played in the terminal, so their `thumbnail` is drawn instead.
 */
export interface Sticker {
  format: "webp" | "tgs" | "webm"
  file: RemoteFile
  width: number
  height: number
  thumbnail?: Picture
  /** The sticker set it belongs to (TDLib's int64 id as a string); absent for stickers without a set. */
  setId?: string
}

/** A sticker that can be sent, favorited or shown in the sticker panel. */
export interface StickerItem extends Sticker {
  emoji: string
}

/** A sticker set without its stickers (the panel's tabs). `cover` is drawn as its icon. */
export interface StickerSetInfo {
  id: string
  title: string
  /** Short name, as in t.me/addstickers/<name>. */
  name: string
  installed: boolean
  /** Number of stickers in the set. */
  count: number
  cover?: StickerItem
}

export interface StickerSet extends StickerSetInfo {
  stickers: StickerItem[]
}

/** What the sticker panel opens with: favorites, recently sent and the installed sets, in Telegram's order. */
export interface StickerPanel {
  favorites: StickerItem[]
  recent: StickerItem[]
  sets: StickerSetInfo[]
}

export type MediaKind = "photo" | "video" | "animation" | "videoNote" | "document" | "audio" | "voice"

/** A photo, video, GIF, file, song or voice message. */
export interface Media {
  kind: MediaKind
  /** The whole file: the largest photo size, the video, the document… */
  file: RemoteFile
  /** Shown inline: a photo size that suits the terminal, or the thumbnail (JPEG or PNG). */
  preview?: Picture
  /** A tiny blurred JPEG (base64), shown until `preview` is downloaded. */
  minithumbnail?: string
  width?: number
  height?: number
  /** Seconds. */
  duration?: number
  fileName?: string
  mimeType?: string
  /** Songs. */
  title?: string
  performer?: string
  /** Hidden behind a spoiler until clicked. */
  spoiler?: boolean
}

export interface User {
  id: UserId
  firstName: string
  lastName: string
  username?: string
  photo?: Photo
}

export type ChatKind = "private" | "group" | "supergroup" | "channel" | "secret"

/** Which list a chat appears in. Mirrors TDLib's chatListMain / chatListArchive / chatListFolder. */
export type ChatListRef = { kind: "main" } | { kind: "archive" } | { kind: "folder"; id: number }

export interface ChatPosition {
  list: ChatListRef
  /** Sort key within the list, as a decimal int64 string. Higher sorts first. */
  order: string
  isPinned: boolean
}

/** Unsent text kept per chat and synced to Telegram. */
export interface Draft {
  text: FormattedText
  replyTo?: MessageId
}

export interface Chat {
  id: ChatId
  kind: ChatKind
  title: string
  unreadCount: number
  /** Id of the last message the user has read in this chat. */
  lastReadInboxId: MessageId
  /** Id of the last outgoing message read by the other party (or a group member). */
  lastReadOutboxId: MessageId
  lastMessage?: Message
  positions: ChatPosition[]
  isForum: boolean
  /** Peer user id for private chats (used to recognize Saved Messages). */
  userId?: UserId
  groupId?: number
  basicGroupId?: number
  /** Whether non-admin members can send basic messages (from chat.permissions). */
  canSendMessages?: boolean
  photo?: Photo
  draft?: Draft
  /** Manually marked as unread even when `unreadCount` is 0. */
  markedUnread?: boolean
  /** Notifications are muted for this chat. */
  muted?: boolean
}

export interface Folder {
  id: number
  title: string
}

/** Formatting entity over `FormattedText.text`. Offsets and lengths are in UTF-16 code units, as in TDLib. */
export interface TextEntity {
  offset: number
  length: number
  type:
    | { kind: "bold" | "italic" | "underline" | "strikethrough" | "spoiler" | "code" | "blockquote" | "url" | "mention" | "hashtag" | "email" | "phone" }
    | { kind: "pre"; language?: string }
    | { kind: "textUrl"; url: string }
    | { kind: "mentionName"; userId: UserId }
    | { kind: "other"; name: string }
}

export interface FormattedText {
  text: string
  entities: TextEntity[]
}

export interface Reaction {
  emoji: string
  count: number
  chosen: boolean
}

export interface BotCommand {
  command: string
  description: string
}

export type BotButton = { text: string } & (
  | { kind: "url"; url: string }
  | { kind: "callback"; data: string }
  | { kind: "unsupported" }
)

export interface Poll {
  question: FormattedText
  options: { text: string; count: number; chosen: boolean; correct?: boolean }[]
  order?: number[]
  resultsVisible?: boolean
  total: number
  multiple: boolean
  revote: boolean
  closed: boolean
  restricted?: boolean
  anonymous: boolean
  quiz: boolean
  explanation?: string
}

export interface Topic {
  id: number
  name: string
  unread: number
  lastReadInboxId?: number
  lastReadOutboxId?: number
  closed: boolean
  draft?: Draft
}

export type OutgoingMediaKind = "photo" | "video" | "animation" | "document"

export interface OutgoingMedia {
  path: string
  kind: OutgoingMediaKind
  width?: number
  height?: number
  spoiler?: boolean
}

export interface ProfileMember {
  userId: UserId
  name: string
  status?: string
  role?: "owner" | "admin"
  photo?: Photo
}

export interface ProfilePhoto {
  id: string
  addedDate: number
  media: Media
}

export interface ChatProfile {
  chatId?: ChatId
  userId?: UserId
  title: string
  kind: ChatKind
  subtitle: string
  verified?: boolean
  photo?: Photo
  /** Profile picture history, newest first (current photo first). */
  photos?: ProfilePhoto[]
  bio?: string
  username?: string
  phone?: string
  inviteLink?: string
  memberCount?: number
  members?: ProfileMember[]
  canLeave?: boolean
}

export type SharedMediaTab = "media" | "links" | "files"

export interface SearchPage {
  messages: Message[]
  next?: string
}
export type MessageContent =
  | { kind: "poll"; poll: Poll }
  | { kind: "text"; text: FormattedText }
  | { kind: "media"; media: Media; caption?: FormattedText }
  /** A sticker, or just its emoji where pictures are off or it has nothing drawable. */
  | { kind: "sticker"; emoji: string; sticker?: Sticker }
  /** Anything teletty can't render yet. `label` is a short human name ("Photo", "Sticker"). */
  | { kind: "unsupported"; label: string; caption?: FormattedText }

export type MessageSender = { kind: "user"; id: UserId } | { kind: "chat"; id: ChatId }

/** Who originally sent a forwarded message. */
export type MessageOrigin = { kind: "user"; userId: UserId } | { kind: "chat"; chatId: ChatId } | { kind: "hidden"; name: string }

/** What the user may do with a message (TDLib's getMessageProperties). */
export interface MessageActions {
  canSave: boolean
  canReply: boolean
  canEdit: boolean
  canDeleteForSelf: boolean
  canDeleteForAll: boolean
  canForward: boolean
  canGetLink: boolean
}

export interface Message {
  id: MessageId
  chatId: ChatId
  sender: MessageSender
  /** Unix time, seconds. */
  date: number
  outgoing: boolean
  content: MessageContent
  /** True while the message is still being sent (TDLib gives it a temporary id). */
  pending?: boolean
  /** Why sending failed, if it did. */
  failed?: string
  /** The message this one replies to (usually in the same chat). */
  replyTo?: { chatId: ChatId; messageId: MessageId }
  forwardedFrom?: MessageOrigin
  /** Unix time of the last edit, if edited. */
  editDate?: number
  /** Messages sent together as an album (photos, videos, files or songs) share this id. */
  albumId?: string
  topicId?: number
  reactions?: Reaction[]
  buttons?: BotButton[][]
}

export type AuthState =
  | { kind: "loading" }
  | { kind: "waitPhone" }
  | { kind: "waitQr"; link: string }
  /** `via`: where Telegram sent the code. */
  | { kind: "waitCode"; phone: string; via: CodeDelivery }
  | { kind: "waitPassword"; hint: string }
  | { kind: "waitRegistration" }
  /** A step teletty doesn't handle yet (email login, premium purchase). */
  | { kind: "waitOther"; label: string }
  | { kind: "ready" }
  | { kind: "loggingOut" }
  | { kind: "closed" }

export type CodeDelivery = "app" | "sms" | "call" | "fragment"

export type ConnectionState = "waitingForNetwork" | "connectingToProxy" | "connecting" | "updating" | "ready"

export type TelegramEvent =
  | { type: "forum"; groupId: number; enabled: boolean }
  | { type: "memberCanSend"; scope: "supergroup" | "basicGroup"; id: number; canSend: boolean | "default" }
  | { type: "topics"; chatId: number; topics: Topic[] }
  | { type: "topicPatch"; chatId: ChatId; topicId: number; patch: Partial<Omit<Topic, "id">> }
  | { type: "reactions"; chatId: number; messageId: number; reactions: Reaction[] }
  | { type: "auth"; state: AuthState }
  | { type: "connection"; state: ConnectionState }
  | { type: "me"; userId: UserId }
  | { type: "user"; user: User }
  | { type: "chat"; chat: Chat }
  | { type: "chatPatch"; chatId: ChatId; patch: Partial<Omit<Chat, "id" | "positions">> }
  /** A position with order "0" removes the chat from that list. */
  | { type: "chatPosition"; chatId: ChatId; position: ChatPosition }
  | { type: "folders"; folders: Folder[] }
  | { type: "newMessage"; message: Message }
  | { type: "messageSent"; oldId: MessageId; message: Message }
  /** Sending failed; `message` carries `failed`. */
  | { type: "messageFailed"; oldId: MessageId; message: Message }
  | { type: "messageEdited"; chatId: ChatId; messageId: MessageId; editDate: number; buttons?: BotButton[][] }
  /** A single message fetched on its own (e.g. the target of a reply). Doesn't join the history. */
  | { type: "messageLoaded"; message: Message }
  | { type: "messageContent"; chatId: ChatId; messageId: MessageId; content: MessageContent }
  | { type: "messagesDeleted"; chatId: ChatId; messageIds: MessageId[] }
  /** A page of history, oldest first. Produced by the store from `getHistory` / `getHistoryNewer`.
   *  `reachedStart`: nothing older to load. `detached`: newer messages exist below this window.
   *  `replace`: replace the chat/topic's cached window with this contiguous page. */
  | { type: "history"; chatId: ChatId; messages: Message[]; reachedStart?: boolean; detached?: boolean; replace?: boolean; topicId?: number }
  /** Every chat of `list` has been loaded. Produced by the store from `loadChats`. */
  | { type: "chatListEnd"; list: ChatListRef }
  /** Number of chats with unread messages in `list` (folder and archive badges). */
  | { type: "unreadChats"; list: ChatListRef; count: number }
  | { type: "file"; file: FileInfo }
  | { type: "error"; message: string }

/** A Telegram backend. Commands return promises; resulting state changes arrive as events. */
export interface TelegramService {
  /** Start the backend. `emit` receives every event for the lifetime of the service. */
  start(emit: (event: TelegramEvent) => void): Promise<void>
  /** Login steps. Each moves `auth` to its next state (docs/PLAN.md, Q8). */
  requestQrLogin(): Promise<void>
  /** Leave a pending QR login so a phone number can be entered. Ends in `waitPhone`. */
  cancelQrLogin(): Promise<void>
  submitPhone(phone: string): Promise<void>
  submitCode(code: string): Promise<void>
  submitPassword(password: string): Promise<void>
  register(firstName: string, lastName: string): Promise<void>
  /** End the current session and return to the login flow. */
  logOut(): Promise<void>
  /** Ask the backend to load more chats of `list`; they arrive as `chat`/`chatPosition` events.
   *  Resolves to false once every chat in the list is loaded. */
  loadChats(list: ChatListRef, limit: number): Promise<boolean>
  /** Messages older than `fromMessageId` (0 = newest), oldest first. */
  getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number, topicId?: number): Promise<Message[]>
  /** Messages strictly newer than `afterMessageId` (> 0), oldest first, plus whether the latest message was reached. */
  getHistoryNewer(chatId: ChatId, afterMessageId: MessageId, limit: number, topicId?: number): Promise<{ messages: Message[]; reachedEnd: boolean }>
  botCommands(chatId: ChatId): Promise<BotCommand[]>
  reactions(m: Message): Promise<string[]>
  react(m: Message, emoji: string, remove: boolean): Promise<void>
  vote(m: Message, options: number[]): Promise<void>
  callback(m: Message, data: string): Promise<{ text: string; url?: string; alert?: boolean }>
  topics(chatId: number): Promise<Topic[]>
  searchMessages(query: string, chatId?: number, offset?: string): Promise<SearchPage>
  /** Send text written in Telegram-style markdown (**bold**, __italic__, `code`, [link](url)…). */
  sendText(chatId: ChatId, text: string, replyTo?: MessageId, topicId?: number): Promise<void>
  /** Favorite and recent stickers and the installed sticker sets. */
  stickerPanel(): Promise<StickerPanel>
  stickerSet(setId: string): Promise<StickerSet>
  /** Stickers matching emoji or a keyword, from installed sets first. */
  searchStickers(query: string, chatId?: ChatId): Promise<StickerItem[]>
  sendSticker(chatId: ChatId, sticker: StickerItem, replyTo?: MessageId, topicId?: number): Promise<void>
  /** Add a sticker set to (or remove it from) the installed sets. */
  installStickerSet(setId: string, installed: boolean): Promise<void>
  setFavoriteSticker(sticker: Sticker, favorite: boolean): Promise<void>
  removeRecentSticker(sticker: Sticker): Promise<void>
  /** Send one attachment (or 2–10 as an album) with an optional markdown caption. */
  sendMedia(chatId: ChatId, items: OutgoingMedia[], caption?: string, replyTo?: MessageId, topicId?: number): Promise<void>
  editText(chatId: ChatId, messageId: MessageId, text: string): Promise<void>
  deleteMessages(chatId: ChatId, messageIds: MessageId[], forEveryone: boolean): Promise<void>
  forwardMessages(toChatId: ChatId, fromChatId: ChatId, messageIds: MessageId[]): Promise<void>
  /** Save (or with empty text, clear) the chat's draft. */
  setDraft(chatId: ChatId, text: string, replyTo?: MessageId, topicId?: number): Promise<void>
  getMessage(chatId: ChatId, messageId: MessageId): Promise<Message>
  messageActions(chatId: ChatId, messageId: MessageId): Promise<MessageActions>
  /** A t.me link to the message (public chats, or private supergroups for members). */
  messageLink(chatId: ChatId, messageId: MessageId): Promise<string>
  /** Formatted text back to the markdown the composer edits. */
  toMarkdown(text: FormattedText): string
  /** Chats, contacts and public usernames matching `query`, best first. Unknown chats arrive as `chat` events. */
  searchChats(query: string): Promise<ChatId[]>
  /**
   * Download a file; progress arrives as `file` events. `priority` 1–32 (higher first).
   * With `wait`, resolves once the file is on disk.
   */
  downloadFile(fileId: number, opts?: { priority?: number; wait?: boolean }): Promise<FileInfo | undefined>
  cancelDownload(fileId: number): Promise<void>
  /** Trim the media cache to `bytes` (least recently used first). */
  trimCache(bytes: number): Promise<void>
  pinChat(chatId: ChatId, list: ChatListRef, pinned: boolean): Promise<void>
  archiveChat(chatId: ChatId, archived: boolean): Promise<void>
  markChatRead(chatId: ChatId, read: boolean, lastMessageId?: MessageId): Promise<void>
  muteChat(chatId: ChatId, muted: boolean): Promise<void>
  leaveChat(chatId: ChatId): Promise<void>
  getChatProfile(chatId: ChatId): Promise<ChatProfile>
  getUserProfile(userId: UserId): Promise<ChatProfile>
  getSharedMedia(chatId: ChatId, tab: SharedMediaTab): Promise<Message[]>
  /** Tell the backend the chat is on screen (TDLib uses this for updates and read marking). */
  openChat(chatId: ChatId): Promise<void>
  /** Messages the user has seen on screen. Marks them read (docs/PLAN.md, Q28). */
  viewMessages(chatId: ChatId, messageIds: MessageId[], topicId?: number): Promise<void>
  closeChat(chatId: ChatId): Promise<void>
  close(): Promise<void>
}