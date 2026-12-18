# teletty

Telegram in your terminal. Mouse-first, keyboard-complete, built with [OpenTUI](https://opentui.com) and [TDLib](https://core.telegram.org/tdlib).

> Early development: milestone M0 (foundations). Login arrives in M1. See [docs/PLAN.md](docs/PLAN.md).

## Try it

```sh
bun install
bun run demo          # the UI on offline demo data
```

With API keys from <https://my.telegram.org/apps> in `.env` (see `.env.example`), `bun start` connects to Telegram.

## Keys

| Key                | Action             |
| ------------------ | ------------------ |
| Alt+↑ / Alt+↓      | Previous/next chat |
| Click              | Open a chat        |
| Alt+S, or click < or > | Show/hide the chat list |
| Drag the divider, Alt+Shift+← / → | Resize the chat list |
| Alt+L, or click "Bubbles"/"List" | Switch message layout |
| Alt+W, or click "Wallpaper" | Choose a wallpaper (bubbles) |
| Enter              | Send               |
| F1                 | All shortcuts      |
| Esc                | Close dialog       |
| Ctrl+Q / Ctrl+C    | Quit               |

Override any of them in `~/.config/teletty/config.toml`:

```toml
theme = "auto"              # auto | dark | light | <custom>

[layout]
chat_list_width = 34
sidebar = true

[chat]
layout = "list"             # list | bubbles
wallpaper = "doodles"       # none | doodles | dots | waves | grid | <your file name>
avatars = "auto"            # auto | photos | initials | off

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

Choices you make inside the app (chat list width and visibility, layout, wallpaper) are remembered in `~/.local/state/teletty/preferences.json` and take precedence over `config.toml`, which teletty never rewrites.

## Wallpapers

The bubble layout can show faint ASCII art behind the messages. Besides the built-in patterns, any `.txt` file in `~/.config/teletty/wallpapers/` becomes a wallpaper (named after the file). Small art is tiled; larger pictures are centered. To make one from your own photo, use [ASCII Magic](https://www.ascii-magic.com) and export plain text. Colors are ignored; the theme's faint wallpaper color is used.

## Profile pictures

In terminals that can draw images (kitty, Ghostty, WezTerm, iTerm2) chats show their real profile photos. Elsewhere, and inside tmux, they show colored initials. Force either with `chat.avatars`.

## Files

| What            | Where                                  |
| --------------- | -------------------------------------- |
| Config          | `~/.config/teletty/config.toml`        |
| Wallpapers      | `~/.config/teletty/wallpapers/*.txt`   |
| In-app choices  | `~/.local/state/teletty/preferences.json` |
| Account data    | `~/.local/share/teletty/accounts/`     |
| Logs            | `~/.local/state/teletty/`              |
| Database key    | OS keychain, service `teletty`         |

## Development

| Script                       | What it does                                  |
| ---------------------------- | --------------------------------------------- |
| `bun start`                  | Run (`--debug`, `--test-dc`, `--demo`)        |
| `bun run dev`                | Run with file watching                        |
| `bun test`                   | Tests (headless, no network)                  |
| `bun run test:integration`   | Real TDLib on Telegram's test servers         |
| `bun run typecheck`          | Type-check                                    |

## License

MIT