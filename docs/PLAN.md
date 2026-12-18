# teletty: product & technical plan

Telegram in your terminal. Mouse-first, keyboard-complete, built on OpenTUI.
This document records the decisions from the design grilling (Q1–Q43). Change it when a decision changes.

## 1. Product

| Topic | Decision |
| --- | --- |
| Audience (Q1) | Your daily driver first, but built as a public open-source product and a portfolio piece. |
| Platforms (Q4) | macOS and Linux first (CI-tested, SSH works). Windows next. |
| License (Q13) | MIT. |
| Hosting (Q41, Q43) | Private GitHub repo on the personal account until M2 is usable, then public. Can move to an organization later with GitHub's repository transfer. |
| Secret chats (Q32) | Not in v1. They're listed with a padlock but can't be opened. |

### v1 scope (Q2)
In: chat list with folders, archive and search; history with infinite scroll and read marking; send, reply, edit, delete and forward; reactions; media placeholders, open and download; images inside the terminal; group topics, channels and comments.
Out of v1: desktop notifications, typing and online status, sending voice messages and stickers. Received voice messages as a "▶ 0:12" card that opens the system player.

## 2. Telegram layer

| Topic | Decision |
| --- | --- |
| Engine (Q3) | **TDLib** via `tdl` + `prebuilt-tdlib`. TDLib owns sync, the local database, the chat-list order, unread counts and files. Replaces mtcute. |
| Architecture (Q24) | TDLib updates → teletty's own domain events → the store. The UI never talks to TDLib. `DemoSource` emits the same events for `--demo` and tests. |
| API keys (Q7, Q42) | teletty ships its own keys, overridable with `TELETTY_API_ID` / `TELETTY_API_HASH`. Keys are never committed. Release builds get them from CI secrets at build time. **Before going public, swap to keys registered on the secondary Telegram account.** Development uses `.env`. |
| Login (Q8) | Inside the TUI. QR login by default (`@opentui/qrcode`), with phone, code and 2FA as the fallback. `src/login.ts` goes away. **M1 finding:** TDLib refuses a phone number while a QR login is pending, and a restarted client resumes the QR login from its database. Switching to phone therefore calls `logOut` (before login it only discards the unfinished login), waits for `closed`, and starts a new client, which comes back at the phone step. Verified on the test servers. |
| Accounts (Q9) | One account in v1, with data stored per account so more can be added later. |
| Database encryption (Q15) | Random key kept in the macOS Keychain or Linux Secret Service (`Bun.secrets`). If neither is available, store unencrypted and warn. |
| Storage (Q16) | Message database on. Media cache capped at 1 GB with least-recently-used cleanup, adjustable. |
| Auto-download (Q17) | Thumbnails, then photos in the open chat. Video and files download on click. |
| Read marking (Q28) | Messages are marked read as they become visible (`viewMessages`). Paused while the terminal window is unfocused. |
| Composer markdown (Q26, Q35) | Telegram Desktop-style markdown, parsed by TDLib's `parseMarkdown`. Editing converts back with `getMarkdownText`; TDLib gives up on some nesting (bold split around italic), so then teletty's own converter runs after merging touching entities. The demo backend uses teletty's parser. Shortcuts wrap a selection or insert paired markers: Ctrl+B bold, Ctrl+I or Alt+I italic, Ctrl+Shift+X strike, Ctrl+Shift+P spoiler, Ctrl+Shift+M code (fenced for multiple lines), Ctrl+Shift+K link. Kitty keyboard protocol is on, so Shift+Enter works where supported. |
| Slash commands | At the start of a new message, / opens a filtered list of local actions and ordinary Telegram bot commands. Enter or click runs a local action or inserts a bot command for review. Esc keeps the literal draft. |
| Search steps (b) and (c) | Find / Ctrl+F searches the open chat including its topics. Alt+G searches all chats. Change scope in the dialog, page with More results…, and click or press Enter to open the result in its topic. Uses the reply jump limit of 40 history pages. |
| Search step (a) | A search box at the top of the chat list (replacing the "teletty" title, like Telegram Desktop); typing swaps the list for results, ↑/↓ + Enter or click opens, Esc clears, a click in the chat returns the keyboard to the message box. With the list hidden, Ctrl+K opens the same search as a dialog. Results: your chats match by title instantly; TDLib adds `searchChats`, contacts (`searchContacts` + `createPrivateChat`) and public @usernames (`searchPublicChats`, 4+ characters). The same picker chooses the target for Forward. |
| Logging (Q33) | TDLib's native logging is redirected to a file before rendering, so it never writes over the UI. Logs go to `~/.local/state/teletty/` and rotate. `--debug` raises verbosity. |
| Shipping risk | `bun build --compile` does not embed `libtdjson` (33 MB per platform). Release archives ship it next to the binary. |

## 3. UI and interaction

| Topic | Decision |
| --- | --- |
| Input model (Q5, Q11) | Mouse first, keyboard complete. No vim modes. Telegram Desktop-style keys (Ctrl+K search, Alt+↑/↓ chats, ↑ edits your last message, Esc cancels or closes, Ctrl+↑/↓ select a message). All keys live in one table (`@opentui/keymap`) and can be overridden in TOML. A vim preset is possible later. |
| Layout (Q6, Q23) | Adaptive. 80 columns or more (`layout.narrow_breakpoint`): chat list (~34 columns, resizable with a draggable divider) beside the chat. Under 80: one screen at a time; clicking a chat or Enter opens it, `←`/Esc returns. |
| Chat list panel | Can be hidden (`<` / `>` button at the top of the chat, or Alt+S) and resized by dragging its edge (or Alt+Shift+←/→). Width 24 to 80 columns, never leaving the chat under 40. Remembered in `preferences.json`. Right-clicking a chat (or Alt+Shift+M) opens its actions menu: Preview, Open chat, Pin/Unpin, Mark as read/unread, Mute/Unmute and Archive/Unarchive. Preview (also Alt+P) opens a scrollable pop-up of recent messages without calling `openChat` or `viewMessages`, leaving unread counts untouched; Enter or "Open chat" switches to it. During a drag, apply the latest position once per OpenTUI animation frame. On release, cancel pending work and save the final column immediately. Memoize sidebar preview text, timestamps and bubble width requirements independently of pane size. Benchmark locally with `bun bench/resize.ts`. |
| Message layouts | Two layouts, switchable in Settings or with Alt+L: **list** (all left-aligned with accent bars) and **bubbles** (yours on the right, half-block rounded corners, names only in groups). |
| Wallpapers | ASCII-art wallpapers were removed; image-based wallpapers are planned later. |
| Profile & chat info | Clicking the profile picture or name in the chat header (or a message sender's name/avatar, or Alt+Shift+I / `/info` / sidebar right-click → Info) opens a centered profile sheet showing avatar, title, verified badge, online/member/subscriber subtitle, action pills (Mute/Unmute, Search, Share link, Leave with confirmation), info card (bio/description, `@username`/invite link, phone — clickable to copy) and scrollable tabs (Members for groups, a square thumbnail Media gallery, Links and Files). Opening media from the gallery stacks the viewer on top so Esc returns to the profile. |
| Profile pictures | Pulled forward from M3. Real photos via OpenTUI `<image>` when the terminal supports kitty graphics or sixel (not in tmux), showing TDLib's inline minithumbnail while the small photo downloads. Otherwise Telegram-style colored initials. `chat.avatars` = auto/photos/initials/off. |
| Folders (Q18, Q38) | Our own tab bar above the chat list: tabs sized to their names, unread badges (chats with unread messages, from `updateUnreadChatCount`), scrolls sideways. Ctrl+PgUp/PgDn cycle. Archive is a row at the top of the list that can be collapsed or hidden (`chat_list.archive`, "+"/"−" or Alt+Shift+A, remembered in preferences.json); clicking it or Alt+A shows the archived chats with "← Archived chats" and Esc to return. |
| Back navigation | Every "back" is `←` (clickable) plus Esc: narrow chat → list, archive → all chats, later topic → topic list. `<`/`>` stay reserved for the chat list panel. |
| Topics (Q21) | Opening a topic group shows its topic list in the chat pane. ← or Esc returns to it and refreshes the list. History, read marking, sending and drafts follow the selected topic. Closed topics are read-only. |
| Message actions (Q10) | Right-click context menu, plus keyboard shortcuts on the selected message. No hover buttons. **M2:** Ctrl+↑/↓ select a message; Alt+M (or Shift+F10) opens its menu; Alt+R reply, Alt+E edit, Alt+F forward, Alt+C copy, Delete delete (with a confirm dialog: for everyone / for me, from TDLib's message properties). ↑ in an empty box edits your last message. Esc order: dialog → selection → edit → reply → back. Menu items: Reply, Edit, Copy text, Reveal spoilers, Open link, Copy link, Copy link to message, Forward, Delete. |
| Message grouping | A sender's consecutive messages within 10 minutes (same day, not forwarded) form one block: one header, no gaps. List layout: every sender's picture, yours included, beside the first message of the block, in all chats. Bubbles: other people's pictures beside the last bubble, in groups only (like Telegram). |
| Composer (Q25) | `<textarea>` growing to about 8 lines. Hidden in channels and chats where the user lacks permission to send messages (or closed topics). Enter sends, Shift+Enter adds a line (kitty keyboard protocol), Alt+Enter is the fallback. Paste supported. Drafts sync to Telegram. |
| Message rendering (Q27, Q31) | TDLib entities → OpenTUI `StyledText` (bold, italic, underline, strikethrough, OSC 8 links). Code blocks use OpenTUI `<code>` with lazy-loaded Tree-sitter parsers. `chat.syntax_highlighting` (and Settings → Syntax highlighting) has three modes: `off`, `bundled` (default, offline: OpenTUI's JS/JSX/TS/TSX/Zig/Markdown, `tree-sitter-python`, and 23 bundled `@lumis-sh/wasm-*` grammars for HTML, CSS, C, C++, Rust, Go, Java, Kotlin, C#, PHP, Ruby, Swift, Bash, PowerShell, JSON, YAML, TOML, XML, SQL, Lua, Dockerfile, Diff, Regex), and `extended` (downloads 87 additional pinned `@lumis-sh/wasm-*` grammars from npm on demand, verifying tarball SHA-512 plus parser and query SHA-256 digests and caching them in `~/.cache/teletty/syntax`). Unknown or missing language tags fall back to plain code. Leave one blank row below the chat header. Supported kinds: text, photos, videos, files, links, replies, forwards, album grids, service messages, polls (votable), bot inline buttons, locations, contacts. |
| Spoilers and links (Q37) | Clicking a message reveals all its spoilers. Links open with the terminal's Ctrl/Cmd-click, plus "Open link" and "Copy link" in the context menu. Per-spoiler and plain-click links later. |
| Reactions (Q30) | Quick row plus "More…" in the context menu. More opens a scrollable grid of up to eight columns with arrow navigation, a check for chosen reactions and a name for the focused emoji. Chips under messages toggle your reaction. Request emoji presentation for text-default symbols and let OpenTUI measure the displayed glyphs with a two-cell minimum in the quick row. Keep Telegram’s original reaction string for toggling. Support standard emoji reactions; custom and paid reactions are out of scope for M4. |
| Polls and bot buttons | Vote inline or from the message menu. Multiple-choice polls have a submit step. Support regular callback buttons and confirm HTTP(S) links before opening. Other bot actions are disabled. |
| Images (Q12) | `<image protocol="auto">`: Kitty, sixel, or half-block fallback. A setting switches to `[Photo …]` text cards. Clicking an image opens the pop-up viewer. |
| Search (Q29) | In steps: (a) chats, contacts and public usernames via Ctrl+K; (b) messages in the open chat; (c) messages across all chats. |
| Connection and errors (Q33) | Thin top banner (Waiting for network / Connecting / Updating). Our own toasts for errors (Q38). |
| Copying (Q34) | Mouse selection copies. Context menu has "Copy text" and "Copy link to message". Text uses OSC 52 over SSH. Right-click → Copy image (or select a message and use Alt+M) for photos, album tiles, static stickers and JPEG/PNG/WebP/AVIF/HEIC documents. In the viewer, right-click a photo or press C. Check TDLib can_be_saved, fetch the full file and convert to PNG with Bun.Image (40 MP limit). Write to the local desktop via AppKit on macOS or wl-copy/xclip on Linux. |
| Long lists (Q36) | First a limited window of about 150 rows per list using `<scrollbox>` `anchor()`. Build a full on-screen-only list only if profiling shows a need. |
| Config (Q19) | `~/.config/teletty/config.toml` for settings, keybindings and theme. Click Settings beside the account name or press Ctrl+, or F2. The dialog changes theme, message layout, profile pictures, media display, syntax highlighting, sidebar visibility and the archive row. Choices apply immediately and persist in preferences.json. Restore defaults reloads the startup configuration after confirmation. Keybindings, cache limit and narrow breakpoint stay in TOML. |
| Themes (Q20) | Automatic follows `renderer.themeMode` for dark/light. F2 → Theme also offers Nord, Everforest Dark Medium, Dracula, One Dark, GitHub Dark and SynthWave '84, with palette swatches. All built-ins can be used as custom theme bases. Existing custom definitions take precedence over these additional preset names. Colors are named tokens so a `terminal` theme (the terminal's 16-color palette, `RGBA.fromIndex`) can be added later. |

### Visual style
Full-screen and filled, in the spirit of OpenCode's TUI: layered background surfaces instead of box outlines, thick accent bars for focus, selection and message attribution, generous padding, dialogs on a dimmed backdrop. Details in AGENTS.md.

### OpenTUI first
Use official OpenTUI components and APIs wherever they exist: `box`, `text`/`span`/`a`, `scrollbox`, `textarea`, `input`, `select`, `code`, `image`, `video`, `Portal`, `@opentui/keymap`, `@opentui/qrcode`, the clipboard API, theme mode and palette detection, selection, and `testRender`.

**Built by us**, because OpenTUI has no component for these:

| Size | Pieces |
| --- | --- |
| M | Overlay, modal and focus system; command palette; reaction picker; TDLib entities → StyledText; album grid and image viewer; TDLib native-library packaging. |
| S | Draggable divider; click and double-click detection; context menu; folder tab bar; toasts; visible-message detection; history paging triggers; Enter/Shift+Enter bindings; title cut-off by display width; keymap TOML loader; theme tokens; file logger; snapshot tests. |
| L, only if needed | Full on-screen-only list. |
| Clicks in message text | Done after M2: OpenTUI's `lineInfo` maps the clicked cell to a character, so a left click on a link opens the browser (`open`/`xdg-open`), and on inline code or a code block copies it (OSC 52). A link whose text isn't its address (`[text](url)`) first shows the address with Open / Copy link / Cancel, like Telegram. A drag still selects and copies the selection. |
| Media (M3) | Domain: `{ kind: "media", media, caption }` for photos, videos, GIFs, round videos, files, songs and voice messages; `{ kind: "sticker", emoji, sticker }`; `albumId` from `media_album_id`. Photos show the smallest size at least 800 px on its long side (else the largest) and open the largest. Thumbnails when JPEG, PNG, WebP or GIF; otherwise the minithumbnail, then a gray placeholder. Pictures are `<image fit="cover">` sized from the pixel aspect (cells ≈ 1:2), at most 48 × 16 cells. GIFs up to 8 MB download by themselves and loop muted inline with OpenTUI `<video>` (15 fps); videos, round videos and voice show ▶ and length and open in the system player on click. Files, songs and voice are cards (extension badge, name, size). Albums: one header, pictures in rows of up to three equal tiles (two below 40 columns), files as cards; Ctrl+↑/↓ treat an album as one message, and all its messages are marked read together. Spoiler media shows a placeholder until clicked. |
| Stickers | Draw static WebP stickers with OpenTUI `<image>` in 16 × 8 cells. TGS and WebM use still thumbnails because OpenTUI lacks playback for these formats. Fall back to the emoji in cards mode or if the picture is unavailable. |
| Sending media | Click `+ Attach`, press Alt+U, or run `/attach` to open the file picker (browse folders, filter by name, or paste/drag a path). Alt+V, `/paste`, or "Paste clipboard image" stages a PNG from the local desktop clipboard (AppKit on macOS, wl-paste/xclip on Linux). Staged attachments appear above the composer (up to 10): toggle `[as file]` to send uncompressed, `[spoiler]` for photos/videos/GIFs, or `×` to remove; Enter sends with the box text as caption (or empty). Photos (≤ 10 MB), videos, GIFs and documents map to TDLib `inputMessagePhoto`/`Video`/`Animation`/`Document`, grouped via `sendMessageAlbum` when 2–10 visual items or 2–10 documents are sent together. |
| Media viewer (changes Q12) | Clicking a photo, video, GIF or round video (or Alt+O on the selected message) opens a pop-up viewer filling the window: the full-size photo, or the video playing with sound in OpenTUI `<video>` (GIFs loop muted). Header: sender · time, Show in chat (Enter), and clickable esc. Show in chat closes the viewer, scrolls to the current message and selects it (the whole album for an album tile). Track by message ID because file IDs can repeat. Controls: ‹ n of N › (←/→: every photo and video in the loaded history, albums one by one), ⏸/▶ (Space), a clickable seek bar with times (Shift+←/→ or J/L: 5 s), Sound on/off (M), Open in app (O), Save (S). The whole file downloads at top priority with "Downloading… 45%" over the preview; leaving an unfinished video cancels its download. With `media.images = "cards"` everything opens in its app as before. |
| Jump to a reply | Clicking a reply's quote (or "Go to the original" in the message menu) loads older pages until the original is there (up to 40 pages), then selects it, which highlights it and scrolls to it. Replies to another chat or to deleted messages say so in a toast. |
| Opening and saving files | Files, songs and voice messages: a click (or Alt+O) downloads at top priority with progress ("↓ 45% of 2.3 MB") and then opens the file with the system handler. Clicking while it downloads cancels. Menu: Open / Open in viewer, Cancel download, Save to Downloads (copies to ~/Downloads, never overwriting: "name (2).ext"; photos are named `photo_<date>.jpg`). `media.images = "cards"` shows every kind as a card. |
| Download cache (Q16, Q17) | Background downloads: previews on screen at priority 8, GIFs 4, avatars 1. After login TDLib's `optimizeStorage` trims files to `media.cache_limit_mb` (size only, no age limit; TDLib keeps thumbnails and profile photos). 0 turns the trim off. |
| Demo media | `assets/demo/` holds small original files made with ffmpeg's generators (a Mandelbrot render and zoom, Game of Life, rule 110, a gradient, a sine tone) for the "Photo club" demo chat. No third-party media. |
| Later | Per-spoiler reveal (a click still reveals all spoilers in the message). |

## 4. Quality, CI, release

| Topic | Decision |
| --- | --- |
| Tests (Q22) | UI tests use `testRender` with `DemoService` and never touch the network. An opt-in suite runs real TDLib against Telegram's **test servers**. Never automate a real account. **Update (M0):** Telegram disabled the automatic `99966…` test numbers in 2026 ([tdlib/td#3083](https://github.com/tdlib/td/issues/3083)); a test-server account now needs a real phone number registered through an official mobile app. The suite therefore reuses a session logged in once with `bun start --test-dc`. Decided (Q44): create a test-server account with the **secondary number** via the official app's debug menu (iOS) or Android beta, log in once with `bun start --test-dc` (after M1), run the suite locally. Nightly CI for it is revisited at M5. |
| CI (Q40) | GitHub Actions: `bun check` and `bun test` on macOS and Linux for every push and PR. The test-server suite runs nightly. |
| Versioning (Q40) | 0.x.y, Conventional Commits, `release-please` for the changelog and tags. |
| Distribution (Q14) | npm (`bunx teletty`, platform TDLib picked automatically) first. Then GitHub Release archives (binary plus `libtdjson`) and a Homebrew tap, built by CI on tag. |

## 5. Milestones (Q39)

- **M0 Foundations** (done, except the nightly test-server job)**:** TDLib adapter with the event store, `DemoSource` on the same events, logging and TDLib log redirect, config (TOML), theme tokens, keymap, overlay and modal system, toasts, CI.
- **M1 Read** (done)**:** QR and phone login, chat list with folder tabs and archive, chat view with infinite scroll, formatted text, read marking, adaptive layout with the divider. Left for later: trimming long histories to a ~150-row window (Q36), opening chats at the first unread message, a keyboard way to reveal spoilers (comes with message selection in M2).
- **M2 Write** (done)**:** composer, send, reply, edit, delete, forward, drafts, markdown, context menu, copying, search step (a). Also: sender pictures in groups and grouped consecutive messages. Daily-driver point; the repo goes public after this. Left for later: selecting several messages at once.
- **M3 Media** (done)**:** photos and albums in the terminal, files, video and GIFs, image viewer, download cache, and sending photos, videos, GIFs and files (including albums and clipboard images). Added after M3: the pop-up media viewer with video playback, jumping to replied messages, every sender's picture in list layout.
- **M4 Rich** (implemented, offline tested): reactions, polls, bot buttons, topic groups, search steps (b) and (c).
- **M5 Ship:** npm, release archives, Homebrew, swap to the secondary account's API keys, then Windows.

## 6. Before going public (checklist)
- [ ] Register teletty's keys on the secondary Telegram account; put them in CI secrets.
- [ ] Rename the app at my.telegram.org to "teletty".
- [ ] Confirm the repo contains no `.env`, session or database files.