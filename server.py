#!/usr/bin/env python3
"""Solco - a local web interface for yt-dlp.  Run: python server.py"""
import json, os, re, shutil, subprocess, sys, threading, uuid, webbrowser
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    import yt_dlp
except ImportError:
    sys.exit("yt-dlp is missing. Install it with:  pip install -U yt-dlp")

PORT = 8765
BASE = Path(__file__).parent
HOME = Path.home().resolve()
DEFAULT_DIR = HOME / "Music" / "Solco"
HISTORY_FILE = BASE / "history.json"
STATIC = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/style.css": ("style.css", "text/css; charset=utf-8"),
    "/app.js": ("app.js", "application/javascript; charset=utf-8"),
    "/assets/logo.png": ("assets/logo.png", "image/png"),
}
MAX_WORKERS = 3
JOBS, CANCEL = {}, {}
POOL = ThreadPoolExecutor(MAX_WORKERS)
CODECS = {"mp3", "m4a", "opus", "flac", "wav"}
HLOCK = threading.Lock()
JLOCK = threading.Lock()
HAS_FFMPEG = bool(shutil.which("ffmpeg"))
clean = lambda e: re.sub(r"\x1b\[[0-9;]*m", "", str(e)).replace("ERROR: ", "")[:180]

try:
    HISTORY = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
except (OSError, ValueError):
    HISTORY = []


def record(j):
    """Append a finished (or failed) job to the persistent history."""
    keys = ("id", "title", "query", "status", "error", "fmt", "quality", "dir", "artist", "thumb", "duration")
    with HLOCK:
        HISTORY.insert(0, {k: j.get(k, "") for k in keys}
                       | {"at": datetime.now().isoformat(timespec="seconds")})
        del HISTORY[1000:]
        HISTORY_FILE.write_text(json.dumps(HISTORY, ensure_ascii=False, indent=1), encoding="utf-8")


def new_job(title, query, fmt, quality, folder, status="queued", artist="", thumb="", duration=0):
    jid = uuid.uuid4().hex[:8]
    with JLOCK:
        JOBS[jid] = {"id": jid, "title": title, "query": query, "status": status, "progress": 0, "speed": "",
                     "error": "", "fmt": fmt, "quality": quality, "dir": str(folder),
                     "artist": artist, "thumb": thumb, "duration": duration}
        CANCEL[jid] = threading.Event()
    return jid


def run(jid, target, fmt, quality, folder):
    j, ev = JOBS[jid], CANCEL[jid]
    if ev.is_set():
        return
    if not shutil.which("ffmpeg"):
        j.update(status="error", error="FFmpeg not found. Install it and restart Solco.")
        return record(j)

    def hook(d):
        if ev.is_set():
            raise yt_dlp.utils.DownloadCancelled()
        info = d.get("info_dict") or {}
        if info.get("title"):
            j["title"] = info["title"]
        artist = info.get("artist") or info.get("track_artist") or info.get("uploader") or info.get("channel")
        if artist and not j.get("artist"):
            j["artist"] = artist
        thumb = info.get("thumbnail")
        if thumb and not j.get("thumb"):
            j["thumb"] = thumb
        if info.get("duration") and not j.get("duration"):
            j["duration"] = int(info["duration"])
        if d["status"] == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            if total:
                j["progress"] = min(d["downloaded_bytes"] / total * 100, 99)
            j.update(status="downloading", speed=(d.get("_speed_str") or "").strip())
        elif d["status"] == "finished":
            j.update(status="converting", progress=100, speed="")

    pp = [{"key": "FFmpegThumbnailsConvertor", "format": "jpg", "when": "before_dl"},
          {"key": "FFmpegExtractAudio", "preferredcodec": fmt, "preferredquality": quality},
          {"key": "FFmpegMetadata", "add_metadata": True}]
    if fmt != "wav":
        pp.append({"key": "EmbedThumbnail"})
    opts = {"format": "bestaudio/best", "outtmpl": str(Path(folder) / "%(title).150B.%(ext)s"),
            "postprocessors": pp, "writethumbnail": True, "noplaylist": True, "quiet": True,
            "no_warnings": True, "progress_hooks": [hook]}
    try:
        with yt_dlp.YoutubeDL(opts) as y:
            y.download([target])
        j.update(status="done", progress=100, speed="")
        record(j)
    except Exception as e:
        if ev.is_set():
            j["status"] = "canceled"
        else:
            j.update(status="error", error=clean(e))
            record(j)


def expand(jid, url, fmt, quality, folder):
    """Resolve a link: a playlist becomes one job per track, a single video runs directly."""
    j, ev = JOBS[jid], CANCEL[jid]
    try:
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "extract_flat": "in_playlist"}) as y:
            info = y.extract_info(url, download=False)
    except Exception as e:
        j.update(status="error", error=clean(e))
        return record(j)
    if ev.is_set():
        j["status"] = "canceled"
        return
    if info.get("_type") != "playlist":
        j["status"] = "queued"
        return run(jid, url, fmt, quality, folder)
    JOBS.pop(jid, None)
    CANCEL.pop(jid, None)
    entries = [e for e in (info.get("entries") or []) if e]
    tracks = [(e.get("url") or e.get("webpage_url") or "", e) for e in entries]
    tracks = [(link, e) for link, e in tracks if link.startswith("http")]
    if not tracks:
        empty = new_job(url, url, fmt, quality, folder, "error")
        JOBS[empty]["error"] = "The playlist is empty or private."
    for link, e in tracks:
        thumbs = e.get("thumbnails") or []
        thumb = e.get("thumbnail") or (thumbs[-1].get("url", "") if thumbs else "")
        artist = e.get("artist") or e.get("uploader") or e.get("channel") or ""
        duration = int(e.get("duration") or 0)
        POOL.submit(run, new_job(e.get("title") or link, link, fmt, quality, folder,
                                 artist=artist, thumb=thumb, duration=duration), link, fmt, quality, folder)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def host_ok(self):
        return self.headers.get("Host", "").split(":")[0] in ("127.0.0.1", "localhost")

    def do_GET(self):
        if not self.host_ok():
            return self.reply(403, {"error": "Host not allowed"})
        path = self.path.split("?", 1)[0]
        if path in ("/studio", "/studio/", "/v2", "/v2/"):
            self.send_response(302)
            self.send_header("Location", "/")
            self.end_headers()
            return
        if path in STATIC:
            name, ctype = STATIC[path]
            return self.reply(200, (BASE / name).read_bytes(), ctype)
        if path == "/api/jobs":
            with JLOCK:
                jobs = [dict(j) for j in JOBS.values()]
            return self.reply(200, {"jobs": jobs, "dir": str(DEFAULT_DIR),
                                    "ffmpeg": HAS_FFMPEG, "slots": MAX_WORKERS})
        if path == "/api/history":
            with HLOCK:
                hist = list(HISTORY)
            return self.reply(200, {"history": hist})
        self.reply(404, {"error": "Not found"})

    def do_POST(self):
        if not self.host_ok() or self.headers.get("X-Solco") != "1":
            return self.reply(403, {"error": "Request not allowed"})
        try:
            b = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or "{}")
        except ValueError:
            return self.reply(400, {"error": "Invalid JSON"})
        p = self.path
        if p == "/api/add":
            fmt = b.get("fmt") if b.get("fmt") in CODECS else "mp3"
            q = str(b.get("quality"))
            q = q if q in ("128", "192", "256", "320") else "320"
            folder = Path(os.path.expanduser(b.get("dir") or str(DEFAULT_DIR))).resolve()
            if folder != HOME and HOME not in folder.parents:
                return self.reply(400, {"error": "The folder must be inside your user folder."})
            lines = list(dict.fromkeys(l.strip() for l in b.get("items", []) if l.strip()))
            if any("spotify.com" in l or l.startswith("spotify:") for l in lines):
                return self.reply(400, {"error": "Spotify links aren't supported. Type “Artist - Title” or use a YouTube link."})
            try:
                folder.mkdir(parents=True, exist_ok=True)
            except OSError as e:
                return self.reply(400, {"error": f"Can't create the folder: {e}"})
            for l in lines:
                if re.match(r"https?://", l):
                    POOL.submit(expand, new_job(l, l, fmt, q, folder, "resolving"), l, fmt, q, folder)
                else:
                    POOL.submit(run, new_job(l, l, fmt, q, folder), "ytsearch1:" + l, fmt, q, folder)
            return self.reply(200, {"added": len(lines)})
        if p == "/api/cancel":
            jid = b.get("id")
            if jid in CANCEL:
                CANCEL[jid].set()
                if JOBS[jid]["status"] in ("queued", "resolving"):
                    JOBS[jid]["status"] = "canceled"
            return self.reply(200, {})
        if p == "/api/cancel-all":
            with JLOCK:
                for jid, ev in CANCEL.items():
                    if JOBS[jid]["status"] in ("queued", "resolving", "downloading", "converting"):
                        ev.set()
                        if JOBS[jid]["status"] in ("queued", "resolving"):
                            JOBS[jid]["status"] = "canceled"
            return self.reply(200, {})
        if p == "/api/clear":
            with JLOCK:
                for jid in [k for k, v in JOBS.items() if v["status"] in ("done", "error", "canceled")]:
                    JOBS.pop(jid, None)
                    CANCEL.pop(jid, None)
            return self.reply(200, {})
        if p == "/api/history/delete":
            hid = b.get("id")
            with HLOCK:
                HISTORY[:] = [x for x in HISTORY if x.get("id") != hid]
                HISTORY_FILE.write_text(json.dumps(HISTORY, ensure_ascii=False, indent=1), encoding="utf-8")
            return self.reply(200, {})
        if p == "/api/history/clear":
            with HLOCK:
                HISTORY.clear()
                HISTORY_FILE.write_text("[]", encoding="utf-8")
            return self.reply(200, {})
        if p == "/api/open":
            f = Path(os.path.expanduser(b.get("dir") or str(DEFAULT_DIR))).resolve()
            if (f == HOME or HOME in f.parents) and f.is_dir():
                if sys.platform == "win32":
                    os.startfile(f)
                else:
                    subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(f)])
                return self.reply(200, {})
            return self.reply(400, {"error": "That folder doesn't exist yet."})
        self.reply(404, {"error": "Not found"})


if __name__ == "__main__":
    if not HAS_FFMPEG:
        print("Warning: FFmpeg is not installed, conversion won't work.")
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}"
    print(f"Solco is running at {url}  (Ctrl+C to quit)")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
