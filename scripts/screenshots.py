"""Regenerate the README screenshots and the tour GIF in docs/images from the web demo.

    cd app && npx vite build && npx vite preview --port 4173 &
    python3 scripts/screenshots.py [--tour] [http://localhost:4173/]

Every screen is a URL of the web demo, taken with headless Chrome (CHROME overrides where it is)
in light and with reduced motion, so the images don't follow the system's theme and the diagram is
framed at once. --tour also writes docs/images/tour.gif from the same screens (needs ffmpeg). Nothing to install beyond Chrome.
"""

import json
import os
import subprocess
import sys
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.error import HTTPError
from urllib.parse import quote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "images"
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
TOUR = "--tour" in sys.argv[1:]
BASE = ARGS[0] if ARGS else "http://localhost:4173/"
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")


def demo_ids() -> dict:
    snap = json.loads((ROOT / "app" / "src" / "demo" / "demo-snapshot.json").read_text())
    flow = {f["name"]: f["id"] for f in snap["insights"]["flows"]}
    prod = {n["name"]: n["id"] for n in snap["nodes"] if not n.get("env") or n["env"].get("value") == "prod"}
    invoice = next(n["id"] for n in snap["nodes"] if "InvoiceProcessor" in n["name"])
    return {
        "web": quote(flow["Web requests to checkout"], safe=""),
        "uploads": quote(flow["Files uploaded to reports-uploads"], safe=""),
        "worker": quote(prod["reports-worker"], safe=""),
        "invoice": quote(invoice, safe=""),
    }


def screens(ids: dict) -> list[tuple[str, str]]:
    return [
        ("home.png", "#/"),
        ("overview.png", "#/?show=attention"),
        ("flow.png", f"#/flow/{ids['web']}"),
        ("error-logs.png", f"#/?selected={ids['invoice']}"),
        ("iam-mapped.png", f"#/flow/{ids['uploads']}?selected={ids['worker']}"),
        ("cleanup.png", "#/cleanup"),
        ("app.png", "#/app/billing"),
    ]


class Framed(BaseHTTPRequestHandler):
    """The web demo, plus `/framed?<size>#<where>`: a screen of it in a frame of exactly that size.

    Headless Chrome opens a page shorter than the window asked for, and never narrower than 500 px, so
    the diagram would be framed for another size. The frame is of the demo's own origin, or Chrome
    would take the picture without waiting for it.
    """

    def do_GET(self) -> None:
        if self.path.startswith("/framed"):
            page = """<body style="margin:0"><script>
              const [w, h] = location.search.slice(1).split(",");
              const f = Object.assign(document.createElement("iframe"), { width: w, height: h, src: "/" + decodeURIComponent(location.hash.slice(1)) });
              f.style = "border:0;display:block";
              document.body.append(f);
            </script>"""
            kind, body = "text/html", page.encode()
        else:
            try:
                with urlopen(BASE.rstrip("/") + self.path) as r:
                    kind, body = r.headers.get("content-type", "application/octet-stream"), r.read()
            except HTTPError as e:  # the icon Chrome asks for by itself
                return self.send_error(e.code)
        self.send_response(200)
        self.send_header("content-type", kind)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_: object) -> None:
        pass


SERVER = ThreadingHTTPServer(("localhost", 0), Framed)


def shoot(path: Path, where: str, profile: str, size: str = "1440,900", scale: int = 1) -> None:
    url = f"http://localhost:{SERVER.server_port}/framed?{size}#{quote(where, safe='')}"
    path.unlink(missing_ok=True)
    ran = subprocess.run(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--force-prefers-reduced-motion",
            "--blink-settings=preferredColorScheme=1",
            "--hide-scrollbars",
            f"--force-device-scale-factor={scale}",
            f"--user-data-dir={profile}",
            f"--window-size={size}",
            "--virtual-time-budget=8000",
            f"--screenshot={path}",
            url,
        ],
        capture_output=True,
        text=True,
    )
    # Chrome may fail to close a page with a frame, once its picture is taken: the picture is what counts.
    if not path.exists():
        raise SystemExit(f"Chrome took no picture of {where}:\n{ran.stderr}")
    print("wrote", path)


def main() -> None:
    Thread(target=SERVER.serve_forever, daemon=True).start()
    kept = {"overview.png", "flow.png", "error-logs.png", "iam-mapped.png", "cleanup.png"}
    with tempfile.TemporaryDirectory() as tmp:
        frames = []
        for name, where in screens(demo_ids()):
            path = (OUT / name) if name in kept else (Path(tmp) / name)
            shoot(path, where, str(Path(tmp) / "profile"))
            frames.append(path)
        shoot(OUT / "tray-popover.png", "?view=tray", str(Path(tmp) / "profile"), "360,480", 2)
        if TOUR:
            # Home, what needs attention, a flow, why it fails, an app: two seconds each.
            order = [frames[i] for i in (0, 1, 2, 3, 6)]
            for i, f in enumerate(order):
                (Path(tmp) / f"tour{i:02d}.png").write_bytes(f.read_bytes())
            gif = OUT / "tour.gif"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-loglevel", "error", "-framerate", "0.5", "-i", str(Path(tmp) / "tour%02d.png"),
                    "-vf", "fps=8,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4",
                    str(gif),
                ],
                check=True,
            )
            print("wrote", gif)


if __name__ == "__main__":
    main()
