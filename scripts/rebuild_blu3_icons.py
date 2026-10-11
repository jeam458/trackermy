"""Crop BLU3 logo tight + regenerate icons filling the FULL canvas (cover)."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(r"C:\Users\jeam\Desktop\guardDh\trackermy")
SRC = ROOT / "public" / "brand" / "blu3-logo.png"
PUBLIC = ROOT / "public"
BRAND = PUBLIC / "brand"
ANDROID_RES = ROOT / "android" / "app" / "src" / "main" / "res"

# Edge-to-edge: logo covers the square (puede recortar lados del portrait).
FILL_COVER = 1.0
BG_LAUNCHER = (26, 29, 34, 255)  # #1A1D22


def alpha_bbox(arr: np.ndarray, alpha_thr: int = 8) -> tuple[int, int, int, int]:
    """Bbox de todo lo opaco (no connected-component: evita perder montañas/texto)."""
    ys, xs = np.where(arr[:, :, 3] > alpha_thr)
    if len(xs) == 0:
        raise SystemExit("no opaque pixels")
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def crop_logo() -> Image.Image:
    img = Image.open(SRC).convert("RGBA")
    arr = np.array(img)
    x0, y0, x1, y1 = alpha_bbox(arr)
    cropped = arr[y0:y1, x0:x1].copy()
    mask = cropped[:, :, 3] <= 16
    cropped[mask, 3] = 0
    cropped[mask, 0:3] = 0
    out = Image.fromarray(cropped, "RGBA")
    print("cropped", img.size, "->", out.size)
    return out


def fit_cover(
    logo: Image.Image,
    size: int,
    *,
    background: tuple[int, int, int, int] | None,
    fill: float = FILL_COVER,
) -> Image.Image:
    """Escala el logo para cubrir el cuadrado (sin franjas arriba/abajo)."""
    if background is None:
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    else:
        canvas = Image.new("RGBA", (size, size), background)

    target = max(1, int(size * fill))
    lw, lh = logo.size
    scale = max(target / lw, target / lh)
    nw, nh = max(1, int(round(lw * scale))), max(1, int(round(lh * scale)))
    scaled = logo.resize((nw, nh), Image.Resampling.LANCZOS)
    x = (size - nw) // 2
    y = (size - nh) // 2
    canvas.alpha_composite(scaled, (x, y))
    return canvas


def save(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    print("saved", path.relative_to(ROOT), img.size)


def main() -> None:
    logo = crop_logo()
    save(logo, BRAND / "blu3-logo.png")
    save(logo, BRAND / "patt-logo.png")

    for side in (512, 192):
        mark = fit_cover(logo, side, background=None)
        if side == 512:
            save(mark, BRAND / "blu3-app-icon-512.png")
            save(mark, BRAND / "patt-app-icon-512.png")
        else:
            save(mark, BRAND / "blu3-icon-192.png")
            save(mark, BRAND / "patt-icon-192.png")

    icon512 = fit_cover(logo, 512, background=BG_LAUNCHER)
    icon192 = fit_cover(logo, 192, background=BG_LAUNCHER)
    # Adaptive: también a full bleed (usuario pide logo ocupando todo).
    maskable = fit_cover(logo, 512, background=BG_LAUNCHER)
    save(icon512, PUBLIC / "icon-512.png")
    save(icon192, PUBLIC / "icon-192.png")
    save(icon512, PUBLIC / "icon512_rounded.png")
    save(maskable, PUBLIC / "icon512_maskable.png")

    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, side in densities.items():
        base = ANDROID_RES / folder
        launcher = fit_cover(logo, side, background=BG_LAUNCHER)
        fg = fit_cover(logo, side, background=None)
        save(launcher, base / "ic_launcher.png")
        save(launcher, base / "ic_launcher_round.png")
        save(fg, base / "ic_launcher_foreground.png")

    print("done")


if __name__ == "__main__":
    main()
