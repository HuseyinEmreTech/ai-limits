# AI Coding Limits

See how much of your AI coding plan is used up, right in the GNOME top bar: **Claude, Codex, OpenCode Go and Antigravity**, without an API key.

<img src="docs/panel-menu.png" width="380" alt="Top bar with a percentage for each source, and the open menu with a bar and a reset time for every limit, in Turkish">

## Features

- One icon and percentage per source in the top bar, orange from 80% and red from 95%
- 5-hour, weekly and monthly limits in the menu, each with its reset time
- The top bar shows the fullest limit, or always the 5-hour or the weekly one
- Updates every 30 seconds, or less often if you choose so in the settings
- Each source can be turned off
- English and Turkish

## Where the numbers come from

| Source | Read from | What you need |
|---|---|---|
| Claude | Local logs of [T3 Code](https://github.com/pingdotgg/t3code) | Claude used through T3 Code; the values change only while you use it there |
| Codex | Session files in `~/.codex/sessions` (or `$CODEX_HOME/sessions`) | The Codex CLI |
| OpenCode Go | `opencode api --standalone` | OpenCode 2, signed in |
| Antigravity | `agy usage --json` ([documented](https://antigravity.google/docs/cli/commands/usage)) | The Antigravity CLI 1.5.22 or later, signed in |

For Antigravity the top bar shows the Gemini limit; the menu also lists the separate Claude / GPT limit.

## Privacy

The extension asks for no key or login, never reads your credentials, has no telemetry and makes no network requests of its own. The `opencode` and `agy` commands contact their own services to get the numbers, at the interval set in the settings (30 seconds by default) and when you open the menu. A longer interval uses less processor time and battery.

## Install from source

```sh
git clone https://github.com/HuseyinEmreTech/ai-limits.git
cd ai-limits
gnome-extensions pack --force --extra-source=lib --extra-source=icons --extra-source=LICENSE
gnome-extensions install --force ai-limits@huseyinemretech.github.io.shell-extension.zip
```

Log out and back in, then:

```sh
gnome-extensions enable ai-limits@huseyinemretech.github.io
```

Made for GNOME 50 and 51. It was tested on GNOME 51; GNOME 50 is untested, and Codex was tested with sample data only. [Reports are welcome](https://github.com/HuseyinEmreTech/ai-limits/issues).

## Development

```sh
gjs -m tests/run.js
```

## Türkçe

Claude, Codex, OpenCode Go ve Antigravity limitlerinin ne kadarını kullandığını GNOME üst çubuğunda gösterir. API anahtarı istemez, giriş bilgilerini okumaz.

- **Claude:** T3 Code'un yerel günlüklerinden okunur, yalnızca Claude'u T3 Code içinde kullandıkça güncellenir.
- **Codex:** `~/.codex/sessions` altındaki oturum kayıtlarından okunur.
- **OpenCode Go:** Kurulu ve giriş yapılmış `opencode` komutuna sorulur. Aylık limit de görünür.
- **Antigravity:** Kurulu ve giriş yapılmış `agy` komutuna sorulur.

Kurulum için yukarıdaki komutları çalıştırın, oturumu kapatıp açın ve eklentiyi etkinleştirin. Dil, eklentinin ayarlarından seçilir.

## License

[GPL-2.0-or-later](LICENSE). Not affiliated with Anthropic, OpenAI, OpenCode or Google.

The Claude, OpenCode and Antigravity logos are trademarks of their owners and only show which service a number belongs to. SVG files: [Simple Icons](https://simpleicons.org) (CC0) and [Lobe Icons](https://github.com/lobehub/lobe-icons) (MIT).
