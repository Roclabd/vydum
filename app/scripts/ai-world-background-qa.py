"""Decode and re-encode one bounded square backdrop without retaining metadata."""
import io
import sys
import warnings
from PIL import Image

MAX_BYTES = 4 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 3_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
raw = sys.stdin.buffer.read(MAX_BYTES + 1)
if not (30 <= len(raw) <= MAX_BYTES):
    sys.exit(1)
with Image.open(io.BytesIO(raw)) as im:
    w, h = im.size
    if im.format != "WEBP" or getattr(im, "is_animated", False) or not (
        128 <= w == h <= 2048 and w * h <= 3_000_000
    ):
        sys.exit(1)
    im.verify()
with Image.open(io.BytesIO(raw)) as im:
    im.load()
    rgb = Image.new("RGB", im.size, "white")
    rgba = im.convert("RGBA")
    rgb.paste(rgba, mask=rgba.getchannel("A"))
    blob = io.BytesIO()
    rgb.save(blob, format="WEBP", quality=86, method=4)
out = blob.getvalue()
if not (30 <= len(out) <= MAX_BYTES):
    sys.exit(1)
sys.stdout.buffer.write(out)

