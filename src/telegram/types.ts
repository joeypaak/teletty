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

export interface Chat {
  id: ChatId
  kind: ChatKind
  title: string
  unreadCount: number
  /** Id of the last message the user has read in this chat. */
  lastReadInboxId: MessageId
  lastMessage?: Message
  positions: ChatPosition[]
  isForum: boolean
  photo?: Photo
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

export type MessageContent =
  | { kind: "text"; text: FormattedText }
  /** Anything teletty can't render yet. `label` is a short human name ("Photo", "Sticker"). */
  | { kind: "unsupported"; label: string; caption?: FormattedText }

export type MessageSender = { kind: "user"; id: UserId } | { kind: "chat"; id: ChatId }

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
  | { type: "messageContent"; chatId: ChatId; messageId: MessageId; content: MessageContent }
  | { type: "messagesDeleted"; chatId: ChatId; messageIds: MessageId[] }
  /** A page of history, oldest first. Produced by the store from `getHistory` results.
   *  `reachedStart`: there is nothing older to load. */
  | { type: "history"; chatId: ChatId; messages: Message[]; reachedStart?: boolean }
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
  /** Ask the backend to load more chats of `list`; they arrive as `chat`/`chatPosition` events.
   *  Resolves to false once every chat in the list is loaded. */
  loadChats(list: ChatListRef, limit: number): Promise<boolean>
  /** Messages older than `fromMessageId` (0 = newest), oldest first. */
  getHistory(chatId: ChatId, fromMessageId: MessageId, limit: number): Promise<Message[]>
  sendText(chatId: ChatId, text: string): Promise<void>
  /** Start downloading a file; progress arrives as `file` events. */
  downloadFile(fileId: number): Promise<void>
  /** Tell the backend the chat is on screen (TDLib uses this for updates and read marking). */
  openChat(chatId: ChatId): Promise<void>
  /** Messages the user has seen on screen. Marks them read (docs/PLAN.md, Q28). */
  viewMessages(chatId: ChatId, messageIds: MessageId[]): Promise<void>
  closeChat(chatId: ChatId): Promise<void>
  close(): Promise<void>
}