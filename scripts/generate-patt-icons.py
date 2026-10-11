from PIL import Image
from pathlib import Path

src = Path(
    r"C:\Users\jeam\.cursor\projects\c-Users-jeam-Desktop-mac-data-jeam\assets\c__Users_jeam_AppData_Roaming_Cursor_User_workspaceStorage_c2d42011731c40b81f3928f809934288_images_Gemini_Generated_Image___6_-fd2424df-ec34-4d93-96f7-85338271379a.png"
)
root = Path(r"C:\Users\jeam\Desktop\guardDh\trackermy")
brand = root / "public" / "brand"
brand.mkdir(parents=True, exist_ok=True)

full = Image.open(src).convert("RGBA")
w, h = full.size
side = min(w, h)
left = (w - side) // 2
top = (h - side) // 2
sq = full.crop((left, top, left + side, top + side))
sq.save(brand / "patt-app-icon.png", optimize=True)
sq.resize((512, 512), Image.Resampling.LANCZOS).save(brand / "patt-app-icon-512.png", optimize=True)
sq.resize((192, 192), Image.Resampling.LANCZOS).save(brand / "patt-icon-192.png", optimize=True)
sq.resize((512, 512), Image.Resampling.LANCZOS).save(root / "public" / "icon-512.png", optimize=True)
sq.resize((192, 192), Image.Resampling.LANCZOS).save(root / "public" / "icon-192.png", optimize=True)
sq.resize((32, 32), Image.Resampling.LANCZOS).save(root / "public" / "favicon.ico")

sizes = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}
res = root / "android" / "app" / "src" / "main" / "res"
bg = (26, 29, 34, 255)
for folder, (launcher, fg) in sizes.items():
    d = res / folder
    d.mkdir(parents=True, exist_ok=True)
    canvas = Image.new("RGBA", (launcher, launcher), bg)
    icon = sq.resize((launcher, launcher), Image.Resampling.LANCZOS)
    canvas.alpha_composite(icon)
    canvas.save(d / "ic_launcher.png")
    canvas.save(d / "ic_launcher_round.png")
    fg_img = Image.new("RGBA", (fg, fg), (0, 0, 0, 0))
    inner = int(fg * 0.72)
    scaled = sq.resize((inner, inner), Image.Resampling.LANCZOS)
    off = (fg - inner) // 2
    fg_img.alpha_composite(scaled, (off, off))
    fg_img.save(d / "ic_launcher_foreground.png")

print("icons ok")
