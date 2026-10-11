"""Remove checkerboard/white background; keep BLU3 logo with transparency."""
from pathlib import Path
from collections import deque
import numpy as np
from PIL import Image

SRC = Path(
    r"C:\Users\jeam\.cursor\projects\c-Users-jeam-Desktop-mac-data-jeam\assets"
    r"\c__Users_jeam_AppData_Roaming_Cursor_User_workspaceStorage_"
    r"c2d42011731c40b81f3928f809934288_images_Gemini_Generated_Image_"
    r"e1mrk4e1mrk4e1mr-79964ac7-4279-41a3-9c4e-9a1b8bf80574.png"
)
ROOT = Path(r"C:\Users\jeam\Desktop\guardDh\trackermy")


def is_bg(rgb) -> bool:
    r, g, b = int(rgb[0]), int(rgb[1]), int(rgb[2])
    mx = max(r, g, b)
    mn = min(r, g, b)
    # Negro / casi negro (relleno residual alrededor del logo).
    if mx <= 18:
        return True
    # Checkerboard / gray card: canales casi iguales (no beige cálido del escudo).
    if abs(r - g) <= 12 and abs(g - b) <= 12 and abs(r - b) <= 12:
        if 130 <= r <= 255:
            return True
        # Grises medios oscuros del tablero (~100–129), sin tocar montañas (~más verdes).
        if 100 <= r <= 129 and (mx - mn) <= 8:
            return True
    return False


def main() -> None:
    img = Image.open(SRC).convert("RGBA")
    arr = np.array(img)
    h, w = arr.shape[:2]
    print("size", w, h)

    visited = np.zeros((h, w), dtype=bool)
    bg_mask = np.zeros((h, w), dtype=bool)
    q: deque[tuple[int, int]] = deque()

    for x in range(w):
        for y in (0, h - 1):
            if is_bg(arr[y, x]):
                q.append((x, y))
                visited[y, x] = True
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y, x] and is_bg(arr[y, x]):
                q.append((x, y))
                visited[y, x] = True

    while q:
        x, y = q.popleft()
        bg_mask[y, x] = True
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny, nx]:
                if is_bg(arr[ny, nx]):
                    visited[ny, nx] = True
                    q.append((nx, ny))

    out = arr.copy()
    out[bg_mask, 3] = 0

    alpha = out[:, :, 3]
    ys, xs = np.where(alpha > 0)
    if len(xs) == 0:
        raise SystemExit("no opaque pixels — background removal too aggressive")
    pad = 8
    x0, x1 = max(0, int(xs.min()) - pad), min(w, int(xs.max()) + pad + 1)
    y0, y1 = max(0, int(ys.min()) - pad), min(h, int(ys.max()) + pad + 1)
    cropped = out[y0:y1, x0:x1]
    result = Image.fromarray(cropped, "RGBA")

    dests = [
        ROOT / "public/brand/blu3-logo.png",
        ROOT / "public/brand/patt-logo.png",
    ]
    for d in dests:
        d.parent.mkdir(parents=True, exist_ok=True)
        result.save(d, "PNG")
        print("saved", d, result.size)

    c = np.array(result)
    print("corner alpha", int(c[0, 0, 3]), int(c[0, -1, 3]), int(c[-1, 0, 3]), int(c[-1, -1, 3]))
    print("opaque ratio", float((c[:, :, 3] > 0).mean()))
    print("bg_pixels", int(bg_mask.sum()))


if __name__ == "__main__":
    main()
