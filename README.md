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
| Enter              | Send               |
| F1                 | All shortcuts      |
| Esc                | Close dialog       |
| Ctrl+Q / Ctrl+C    | Quit               |

Override any of them in `~/.config/teletty/config.toml`:

```toml
theme = "auto"              # auto | dark | light | <custom>

[layout]
chat_list_width = 32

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

## Files

| What            | Where                                  |
| --------------- | -------------------------------------- |
| Config          | `~/.config/teletty/config.toml`        |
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