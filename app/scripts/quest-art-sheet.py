# Local technical QC only, never an image moderation decision.
import argparse
from collections import deque
import hashlib
import os
from pathlib import Path

import shutil
import stat
import subprocess
import sys
import tempfile

MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 3_000_000
TIMEOUT = 15


class Invalid(ValueError):
    pass


def regular(path, directory=False):
    mode = path.lstat()
    if stat.S_ISLNK(mode.st_mode) or getattr(mode, "st_file_attributes", 0) & 0x400:
        raise Invalid("links or reparse points are not inputs")
    if not (stat.S_ISDIR(mode.st_mode) if directory else stat.S_ISREG(mode.st_mode)):
        raise Invalid("unexpected path type")
    return mode


def root_path(value):
    path = Path(value)
    if not path.is_absolute() or ".." in path.parts:
        raise Invalid("root must be an absolute private working directory")
    for p in (path, *path.parents):
        regular(p, directory=True)
    if path == path.parent:
        raise Invalid("root must not be a volume root")
    return path


def decode(path, kind, Image):
    info = regular(path)
    if not 20 <= info.st_size <= MAX_BYTES:
        raise Invalid("input byte limit")
    with path.open("rb") as source:
        data = source.read(MAX_BYTES + 1)
    if (len(data) != info.st_size or data[:4] != b"RIFF" or data[8:12] != b"WEBP"
            or int.from_bytes(data[4:8], "little") + 8 != len(data)):
        raise Invalid("not one bounded WebP container")
    from io import BytesIO
    # Read dimensions before asking Pillow to decompress pixels.
    with Image.open(BytesIO(data), formats=["WEBP"]) as img:
        w, h = img.size
        if img.format != "WEBP" or img.n_frames != 1 or w * h > MAX_PIXELS:
            raise Invalid("unsupported image geometry or animation")
        if kind == "sheet":
            if w * 2 != h * 3 or w % 3 or h % 2 or not 96 <= w // 3 <= 640:
                raise Invalid("sheet must have six square cells")
        elif w != h or not 128 <= w <= 1500:
            raise Invalid("background must be square")
        img.load()
        clean = Image.new("RGBA", (w, h))
        clean.paste(img.convert("RGBA"))
        return clean


def extract(cell, Image):
    w, h = cell.size
    margin = max(6, w // 14)
    pixels = list(cell.getdata())
    bg = bytearray(a <= 8 or (min(r, g, b) >= 239 and max(r, g, b)-min(r, g, b) <= 16)
                   for r, g, b, a in pixels)
    seen = bytearray(w * h)
    q = deque()
    for i, back in enumerate(bg):
        x, y = i % w, i // w
        if x < margin or x >= w-margin or y < margin or y >= h-margin:
            if not back:
                raise Invalid("sprite leaks into margin")
            if x in (0, w-1) or y in (0, h-1):
                q.append(i)
                seen[i] = 1
    while q:
        i = q.popleft()
        x = i % w
        for j in (i-w, i+w, i-1 if x else -1, i+1 if x+1<w else -1):
            if 0 <= j < w*h and bg[j] and not seen[j]:
                seen[j] = 1
                q.append(j)
    colored = [i for i, pix in enumerate(pixels) if not bg[i] and pix[3] >= 96]
    if len(colored) < max(64, w*h//35):
        raise Invalid("empty or undersized sprite")
    cleaned = Image.new("RGBA", (w, h))
    cleaned.putdata([(0, 0, 0, 0) if seen[i] or pix[3] <= 8 else pix for i,pix in enumerate(pixels)])
    box = cleaned.getbbox()
    if not box or min(box[2]-box[0], box[3]-box[1]) < w//6:
        raise Invalid("sprite box too small")
    cropped = cleaned.crop(box)
    # Test distinctness independent of where the sprite was centered in the cell.
    fingerprint = hashlib.sha256(str(cropped.size).encode() + cropped.tobytes()).digest()
    padded = Image.new("RGBA", (cropped.width+8, cropped.height+8))
    padded.paste(cropped,(4,4))
    return padded, fingerprint


def worker(root, stage):
    try:
        from PIL import Image, ImageStat
    except ImportError as exc:
        raise Invalid("Pillow unavailable; use emoji fallback") from exc
    sheet = decode(root / "sheet.webp", "sheet", Image)
    bg = decode(root / "background.webp", "background", Image)
    if bg.getchannel("A").getextrema()[0] != 255 or max(ImageStat.Stat(bg.convert("RGB")).stddev) < 8:
        raise Invalid("background transparent or essentially flat")
    side = sheet.width // 3
    sprites = [extract(sheet.crop((x*side,y*side,(x+1)*side,(y+1)*side)),Image)
               for y in range(2) for x in range(3)]
    if len({fingerprint for _,fingerprint in sprites}) != 6:
        raise Invalid("duplicate sprites")
    for index,(image,_) in enumerate(sprites,1):
        image.save(stage / f"sprite-{index}.webp", format="WEBP",lossless=True,method=0)
    bg.convert("RGB").save(stage / "background.webp", format="WEBP",quality=88,method=0)
    if any(p.stat().st_size>MAX_BYTES for p in stage.iterdir()):
        raise Invalid("output byte limit")


def main():
    parser = argparse.ArgumentParser(description='Validate and slice locally supplied quest artwork.')
    parser.add_argument("--root", required=True, help="absolute path to a private per-job temp directory")
    parser.add_argument("--worker", help=argparse.SUPPRESS)
    args = parser.parse_args()
    stage = None
    try:
        root = root_path(args.root)
        out = root / "out"
        if os.path.lexists(out):
            raise Invalid("output location already exists")
        if args.worker:
            dest = Path(args.worker)
            if dest.parent != root or not dest.name.startswith(".quest-art-"):
                raise Invalid("invalid staging directory")
            regular(dest, directory=True)
            if any(dest.iterdir()):
                raise Invalid("staging directory is not empty")
            worker(root,dest)
            return 0
        stage = Path(tempfile.mkdtemp(prefix=".quest-art-",dir=root))
        run = subprocess.run([sys.executable,str(Path(__file__).resolve()),"--root",str(root),"--worker",str(stage)],
                             timeout=TIMEOUT, check=False)
        if run.returncode != 0:
            raise Invalid("technical check failed")
        if os.path.lexists(out) or set(p.name for p in stage.iterdir()) != {
                *(f"sprite-{i}.webp" for i in range(1,7)), "background.webp"}:
            raise Invalid("unexpected output")
        stage.rename(out)
        return 0
    except (ValueError,OSError,RuntimeError,subprocess.TimeoutExpired) as exc:
        print(f"quest-art: {exc if isinstance(exc,Invalid) else 'decode, filesystem or time budget failure'}",file=sys.stderr)
        return 2
    finally:
        if stage is not None and stage.exists():
            shutil.rmtree(stage,ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
