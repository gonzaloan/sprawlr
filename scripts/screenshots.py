"""Regenerate the README screenshots and the tour GIF in docs/images from the web demo.

    cd app && npx vite build && npx vite preview --port 4173 &
    python3 scripts/screenshots.py [--tour] [http://localhost:4173/]

Every screen is a URL of the web demo, taken with headless Chrome (CHROME overrides where it is)
and reduced motion, so the diagram is framed at once. --tour also writes docs/images/tour.gif
from the same screens (needs ffmpeg). Nothing to install beyond Chrome.
"""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote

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


def shoot(path: Path, url: str, profile: str, size: str = "1440,900", scale: int = 1) -> None:
    subprocess.run(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--force-prefers-reduced-motion",
            "--hide-scrollbars",
            f"--force-device-scale-factor={scale}",
            f"--user-data-dir={profile}",
            f"--window-size={size}",
            "--virtual-time-budget=8000",
            f"--screenshot={path}",
            url,
        ],
        check=True,
        capture_output=True,
    )
    print("wrote", path)


def main() -> None:
    kept = {"overview.png", "flow.png", "error-logs.png", "iam-mapped.png", "cleanup.png"}
    with tempfile.TemporaryDirectory() as tmp:
        frames = []
        for name, where in screens(demo_ids()):
            path = (OUT / name) if name in kept else (Path(tmp) / name)
            shoot(path, BASE + where, str(Path(tmp) / "profile"))
            frames.append(path)
        shoot(OUT / "tray-popover.png", BASE + "?view=tray", str(Path(tmp) / "profile"), "360,480", 2)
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
