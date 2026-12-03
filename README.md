<p align="center">
  <img src="assets/logo.png" alt="Solco logo" width="136" height="136">
</p>

<h1 align="center">Solco</h1>

<p align="center">
  <strong>A local, Hi-Fi vinyl-inspired web interface for <a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a>.</strong><br>
  <em>Solco</em> (Italian for <em>vinyl groove</em>) turns song names, links, and whole playlists into tagged audio files with embedded cover art—100% on your machine.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.9%2B-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.9+">
  <img src="https://img.shields.io/badge/Engine-yt--dlp%20%2B%20FFmpeg-F05336?style=flat-square" alt="yt-dlp + FFmpeg">
  <img src="https://img.shields.io/badge/Local%20Only-127.0.0.1-46D383?style=flat-square" alt="Local Only 127.0.0.1">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-E0AD52?style=flat-square" alt="MIT License"></a>
</p>

---

## Highlights

- **Precision Cutting Deck** — Direct-drive turntable monitor with an articulated tonearm that tracks download progress across the vinyl grooves, live cover-art center label, VU meter, and OLED telemetry readout.
- **Smart Source Queue** — Type `Artist - Title`, paste single URLs or entire playlists, click **Paste**, or drag and drop links and `.txt` tracklists directly onto the composer. Live diagnostics count queries, links, playlists, and catch unsupported Spotify links before you start.
- **Tactile Mastering Controls** — Pick from **MP3, M4A, Opus, FLAC, or WAV** with a segmented bitrate rail (`128k`–`320k`, automatically bypassed for lossless formats) and automatic cover art + metadata embedding.
- **Parallel Transfer Rack** — Downloads up to **3 tracks concurrently** with per-track progress, speed readouts, one-click cancel/retry, and batch controls (*Retry failed*, *Cancel all*, *Clear finished*).
- **Visual Record Crate** — Persistent download archive (`history.json`) with a **Crate Grid** view (with cover art sleeves) and **Chronological Ledger** view, session stats, instant search, codec filters, one-click re-queue, and folder shortcuts.
- **Two Hand-Tuned Themes** — Switch instantly between **Listening Room** (dark obsidian) and **Daylight Studio** (warm alabaster).
- **Zero Build Step & Strictly Local** — Pure Python stdlib + vanilla HTML/CSS/JS. The server binds exclusively to `127.0.0.1` with no telemetry, no accounts, and no third-party servers beyond `yt-dlp`'s own download requests.

---

## Quick Start

### Requirements

- **Python 3.9+**
- **[FFmpeg](https://ffmpeg.org/)** on your `PATH`
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** (`pip install -r requirements.txt`)

### Install

<details open>
<summary><strong>Windows</strong></summary>

```powershell
winget install Python.Python.3.12
winget install Gyan.FFmpeg
```

Reopen PowerShell, then install `yt-dlp`:

```powershell
python -m pip install -r requirements.txt
```

</details>

<details>
<summary><strong>macOS</strong></summary>

```bash
brew install python ffmpeg
pip3 install -r requirements.txt
```

</details>

<details>
<summary><strong>Linux</strong></summary>

```bash
sudo apt install python3 python3-pip ffmpeg   # or your distro's package manager
pip3 install -r requirements.txt
```

</details>

### Run

```bash
python server.py
```

Your browser opens automatically at **http://127.0.0.1:8765**.
By default, files are saved to `~/Music/Solco` (configurable to any folder inside your user directory).

> **Tip:** Video platforms change frequently—keep `yt-dlp` updated with:
> ```bash
> pip install -U yt-dlp
> ```

---

## Supported Formats

| Format | Bitrate Control | Cover Art & Tags | Best For |
| :--- | :--- | :--- | :--- |
| **MP3** | 128 – 320 kbps | Cover art + ID3 tags | Universal compatibility across every player and car stereo |
| **M4A** | 128 – 320 kbps | Cover art + metadata | Apple devices; avoids an extra lossy re-encode on AAC streams |
| **Opus** | 128 – 320 kbps | Cover art + metadata | Highest quality per kilobit; matches YouTube's native audio |
| **FLAC** | Lossless (native) | Cover art + Vorbis tags | Archival container without additional lossy compression |
| **WAV** | Uncompressed PCM | Metadata tags only | Editing in DAWs or legacy tools that expect raw PCM |

> YouTube delivers compressed audio, so transcoding to FLAC or WAV cannot restore lost frequencies. Choose **Opus** or **M4A** to avoid a second lossy generation.

---

## Shortcuts & Workflow Tips

| Shortcut / Action | What it does |
| :--- | :--- |
| `Ctrl + Enter` / `⌘ + Enter` | Start downloading tracks in the source queue |
| `/` (in Record Crate) | Jump straight to history search |
| `Esc` | Dismiss confirmation dialogs |
| Drag & drop `.txt` file | Load a whole list of songs or URLs (one per line) into the composer |

---

## Project Layout

```text
Solco/
├── server.py          # Local HTTP server, API, and yt-dlp / FFmpeg runner
├── index.html         # Solco Studio interface markup
├── style.css          # Listening Room & Daylight Studio themes
├── app.js             # Turntable kinematics, queue polling, and Record Crate UI
├── assets/
│   └── logo.png       # Solco emblem
├── requirements.txt   # Python dependency (yt-dlp)
└── LICENSE            # MIT License
```

Download history is stored locally in `history.json` next to `server.py` (automatically ignored by Git).

---

## Notes & Disclaimer

- **Spotify links are not supported.** `yt-dlp` cannot download directly from Spotify—enter `Artist - Title` or a YouTube link instead.
- Solco is an independent project and is not affiliated with YouTube, Spotify, or the `yt-dlp` project. It is intended for personal use only. You are responsible for complying with the terms of service of any site you access and with the copyright laws of your jurisdiction. Do not redistribute downloaded content.

## License

Released under the [MIT License](LICENSE).
