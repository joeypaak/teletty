# teletty

Telegram in your terminal. Mouse-first, keyboard-complete, built with [OpenTUI](https://opentui.com) and [TDLib](https://core.telegram.org/tdlib).

> Early development: milestone M4 (reactions, polls, bot buttons, forums and message search). See [docs/PLAN.md](docs/PLAN.md).

## Try it

```sh
bun install
bun run demo          # the UI on offline demo data
```

Open **Workshop → General** in the demo to vote, react and try a bot callback. Use **←** or **Esc** to return to the topic list. Search for `sketches` across chats to jump to the Design topic.

With API keys from <https://my.telegram.org/apps> in `.env` (see `.env.example`), `bun start` connects to Telegram.

## Logging in

teletty shows a QR code: on your phone open Telegram → Settings → Devices → Link Desktop Device and scan it. Prefer a phone number? Click "Log in with phone number", then enter the code Telegram sends you and, if you use one, your two-step verification password.

`bun start --demo-login` walks through the login screens offline (code `12345`, password `demo`).

## Keys

| Key                | Action             |
| ------------------ | ------------------ |
| Alt+↑ / Alt+↓      | Previous/next chat |
| Click              | Open a chat        |
| Click a folder tab, Ctrl+PgUp / Ctrl+PgDn | Switch folder |
| Click "Archived chats", Alt+A | Open/close the archive |
| Click + / −, Alt+Shift+A | Expand/collapse the archive row |
| Esc, or click ←    | Back (archive, or the chat list in narrow windows) |
| Scroll up          | Load older messages |
| Click a message    | Reveal its spoilers |
| Click a link       | Open it in the browser (asks first when the text hides the address) |
| Click code or a code block | Copy it |
| Click a photo or video | View it in a pop-up: ←/→ browse, Space play/pause, Shift+←/→ seek, M sound, O open in another app, S save, C copy photo, Enter show in chat, Esc close |
| Click a file       | Open it in its app (click again to cancel a download) |
| Alt+O              | View or open the selected message's media |
| Click a reply's quote | Jump to the original message |
| Find or Ctrl+F / Alt+G | Search messages in this chat / across chats. Click a result or use ↑/↓ and Enter to jump. |
| Right-click a message or Alt+M on a selection | Pick an emoji, open More… for more reactions, vote, or use a bot button. Click a reaction count to toggle it. |
| Ctrl+K, or click the search box | Search chats, people and @usernames (↑/↓, Enter; Esc clears) |
| Settings beside your account, Ctrl+, or F2 | Change appearance, sidebar and media preferences |
| Alt+S, or click < or > | Show/hide the chat list |
| Drag the divider, Alt+Shift+← / → | Resize the chat list |
| Alt+L or Settings → Message layout | Switch message layout |
| Alt+W or Settings → Wallpaper | Choose a wallpaper (bubbles) |
| Ctrl+B / Ctrl+I (also Alt+I) | Bold / italic |
| Ctrl+Shift+X / Ctrl+Shift+P | Strikethrough / spoiler |
| Ctrl+Shift+M / Ctrl+Shift+K | Code (block for multiline selections) / link |
| / at the start of a message | Choose a local action or bot command |
| Enter              | Send               |
| Shift+Enter or Alt+Enter | New line (Shift+Enter needs a kitty-protocol terminal) |
| ↑ (empty box)      | Edit your last message |
| Right-click a message, or Ctrl+↑/↓ then Alt+M | Message menu: reply, edit, copy, links, forward, delete |
| Alt+R / Alt+E / Alt+F / Alt+C / Delete | Reply / edit / forward / copy / delete the selected message |
| Select text with the mouse | Copy it |
| F1                 | All shortcuts      |
| Esc                | Close dialog, cancel selection, edit or reply, then go back |
| Ctrl+Q / Ctrl+C    | Quit               |

Override any of them in `~/.config/teletty/config.toml`:

```toml
theme = "auto"              # auto | dark | light | nord | everforest | dracula | one-dark | github | synthwave-84 | <custom>

[layout]
chat_list_width = 34
sidebar = true
narrow_breakpoint = 80      # below this many columns: one screen at a time

[chat]
layout = "list"             # list | bubbles
wallpaper = "doodles"       # none | doodles | dots | waves | grid | <your file name>
avatars = "auto"            # auto | photos | initials | off
syntax_highlighting = "bundled"  # off | bundled | extended (downloads more languages on first use)

[chat_list]
archive = "collapsed"       # collapsed | expanded | hidden

[media]
images = "inline"           # inline | cards
cache_limit_mb = 1024

[keys]
"chat.next" = ["alt+down", "ctrl+n"]
"app.help" = "none"         # unbind

[themes.mine]
base = "dark"
accent = "#ff79c6"
```

Click **Settings** next to your account or press **Ctrl+,** or **F2**, even with the sidebar hidden. Use ↑/↓ and Enter or click a setting. **← Settings** or Esc returns from a choice. Selecting a wallpaper switches to bubbles. **Restore defaults…** restores the configuration loaded at startup after confirmation.

**F2 → Theme** shows color samples for Nord, Everforest (Dark Medium), Dracula, One Dark, GitHub (Dark) and SynthWave '84. Automatic follows your terminal’s light or dark background. Use the lowercase names above for either `theme` or a custom theme’s `base` (except `auto`). Existing custom themes with the same names as these presets take precedence.

Theme, profile pictures, media display, syntax highlighting, chat list width and visibility, layout, wallpaper and archive row choices are remembered in `~/.local/state/teletty/preferences.json` and take precedence over `config.toml`, which teletty never rewrites.

## Writing

Type `/` to filter commands. Use ↑/↓ and Enter or click a result. Local actions are `/settings`, `/help`, `/find`, `/search`, `/layout` and `/wallpaper`. Selecting a bot command inserts it; add any arguments and press Enter to send. Esc dismisses suggestions and keeps the text. Try `/bu` in Workshop → General in the demo.

Formatting shortcuts wrap selected text or insert paired markers. Some terminals need the Kitty keyboard protocol for Ctrl+, Ctrl+I and Ctrl+Shift combinations. Use F2 for Settings and Alt+I for italics if needed.

To highlight a code block, put the language after the opening backticks. Bundled offline grammars cover JavaScript/JSX, TypeScript/TSX, HTML, CSS, C, C++, Rust, Go, Zig, Python, Java, Kotlin, C#, PHP, Ruby, Swift, Bash, PowerShell, JSON, YAML, TOML, XML, SQL, Markdown, Lua, Dockerfile, Diff and Regex. Switch **Settings → Syntax highlighting** (or `chat.syntax_highlighting`) to **Extended** to download 87 additional pinned grammars from npm on first use (verified by SHA-512/SHA-256 and cached), or **Off** to disable highlighting. Other blocks display as plain code.

````text
```ts
const result = 42
```
````

The message box takes Telegram-style markdown: `**bold**`, `__italic__`, `~~strike~~`, `||spoiler||`, `` `code` ``, ``` ```code blocks``` ``` and `[text](https://link)`. Whatever you leave unsent is kept as the chat's draft, synced with your other devices. Copying uses the terminal's clipboard support (OSC 52), so it also works over SSH; tmux needs `set -g set-clipboard on`.

## Wallpapers

The bubble layout can show faint ASCII art behind the messages. Besides the built-in patterns, any `.txt` file in `~/.config/teletty/wallpapers/` becomes a wallpaper (named after the file). Small art is tiled; larger pictures are centered. To make one from your own photo, use [ASCII Magic](https://www.ascii-magic.com) and export plain text. Colors are ignored; the theme's faint wallpaper color is used.

## Profile pictures

Click **Show in chat** in the viewer header or press Enter to close the viewer and highlight the current message. For an album, this highlights the whole album.

Right-click a photo, album tile, static WebP sticker or supported image attachment and choose **Copy image**. In the viewer, right-click the photo or press **C** to copy it directly. This puts a full-size PNG on the desktop clipboard of the computer running teletty. macOS uses the system pasteboard; Linux needs `wl-copy` (Wayland) or `xclip` (X11). Image copying requires permission to save the message and does not travel over OSC 52.

Static WebP stickers appear inline. Animated and video stickers use a still thumbnail when available. Cards mode and stickers without a usable image show the emoji.

Photos, video thumbnails and GIFs are drawn in the chat: sharp in terminals with kitty graphics or sixel, as colored blocks elsewhere. Set `media.images = "cards"` to show them as cards instead. Files, songs and voice messages are cards. Click a card to open it in your system’s app; right-click → Save to Downloads keeps a copy. teletty keeps at most `media.cache_limit_mb` of downloaded media and removes the least recently used beyond that.

In terminals that can draw images (kitty, Ghostty, WezTerm, iTerm2) chats show their real profile photos. Elsewhere, and inside tmux, they show colored initials. Force either with `chat.avatars`.

## Files

| What            | Where                                  |
| --------------- | -------------------------------------- |
| Config          | `~/.config/teletty/config.toml`        |
| Wallpapers      | `~/.config/teletty/wallpapers/*.txt`   |
| In-app choices  | `~/.local/state/teletty/preferences.json` |
| Account data    | `~/.local/share/teletty/accounts/`     |
| Logs            | `~/.local/state/teletty/`              |
| Syntax cache    | `~/.cache/teletty/syntax/`             |
| Database key    | OS keychain, service `teletty`         |

## Development

| Script                       | What it does                                  |
| ---------------------------- | --------------------------------------------- |
| `bun start`                  | Run (`--debug`, `--test-dc`, `--demo`, `--demo-login`) |
| `bun run dev`                | Run with file watching                        |
| `bun bench/resize.ts`        | Offline sidebar drag benchmark (list and bubbles, 1 or 4 moves per frame) |
| `bun test`                   | Tests (headless, no network)                  |
| `bun run test:integration`   | Real TDLib on Telegram's test servers         |
| `bun run typecheck`          | Type-check                                    |

## License

MIT