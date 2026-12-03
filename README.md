# Solco

A small, local web interface for [yt-dlp](https://github.com/yt-dlp/yt-dlp). Type song names or paste links (single videos or whole playlists), pick a format, and Solco saves the audio to your computer with cover art and tags.

Everything runs on your machine: the server only listens on `127.0.0.1`, and nothing is sent anywhere except the requests yt-dlp makes to download the audio.

## Features

- Search by name (`Artist - Title`) or paste YouTube links
- Playlists are expanded into one queue item per track, with overall progress on the vinyl
- MP3, M4A, Opus, FLAC or WAV, with selectable bitrate
- Cover art and metadata embedded in the files
- Up to 3 parallel downloads, with per-track cancel
- Persistent download history with search, "Download again" and "Open folder"

## Requirements

- Python 3.9 or newer
- [FFmpeg](https://ffmpeg.org/)
- yt-dlp (`pip install -r requirements.txt`)

### Install on Windows

```powershell
winget install Python.Python.3.12
winget install Gyan.FFmpeg
```

Reopen PowerShell, then:

```powershell
py -m pip install -r requirements.txt
```

### Install on macOS

```bash
brew install python ffmpeg
pip3 install -r requirements.txt
```

### Install on Linux

```bash
sudo apt install python3 python3-pip ffmpeg   # or your distro's equivalent
pip3 install -r requirements.txt
```

## Usage

```bash
python server.py        # on Windows: py server.py
```

Your browser opens at <http://127.0.0.1:8765>. Files are saved to `~/Music/Solco` by default; you can pick any folder inside your user directory.

Keep yt-dlp up to date, since sites change often: `pip install -U yt-dlp`.

## Notes

- **Spotify links are not supported.** yt-dlp can't download from Spotify. Type `Artist - Title` instead.
- YouTube serves compressed audio, so converting to MP3 or FLAC can't improve quality. Opus or M4A avoid a second lossy step.
- History is stored in `history.json` next to `server.py` (ignored by git).

## Project layout

```
server.py        local HTTP server and yt-dlp wrapper
index.html       interface
style.css        styles
app.js           client logic
requirements.txt
```

## Disclaimer

Solco is an independent project and is not affiliated with YouTube, Spotify or the yt-dlp project. It is meant for personal use. You are responsible for complying with the terms of service of the sites you download from and with the copyright laws of your country. Don't redistribute downloaded content.

## License

Add a license of your choice (for example MIT) before publishing.
