/**
 * teletty's own domain model. UI and state only depend on these types,
 * never on mtcute directly, so the Telegram layer can be swapped or mocked.
 */
export interface Chat {
  id: number
  title: string
  unreadCount: number
  lastMessage?: string
}

export interface Message {
  id: number
  chatId: number
  senderName: string
  text: string
  date: Date
  outgoing: boolean
}

export interface ChatSource {
  /** Human-readable label shown in the status bar, e.g. "demo" or "@username". */
  readonly label: string
  connect(): Promise<void>
  listChats(limit?: number): Promise<Chat[]>
  getHistory(chatId: number, limit?: number): Promise<Message[]>
  sendText(chatId: number, text: string): Promise<Message>
  /** Subscribe to incoming messages. Returns an unsubscribe function. */
  onMessage(handler: (message: Message) => void): () => void
  close(): Promise<void>
}