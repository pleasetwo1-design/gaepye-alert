"""홈 화면 아이콘(PNG)을 만듭니다. 이미 있으면 건너뜁니다."""
import pathlib
from PIL import Image, ImageDraw

OUT = pathlib.Path(__file__).resolve().parent.parent / "icons"


def draw(size, maskable=False):
    s = size * 4
    im = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    bg = (15, 107, 92, 255)
    if maskable:
        d.rectangle([0, 0, s, s], fill=bg)
        pad = int(s * 0.18)
    else:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=bg)
        pad = int(s * 0.12)
    c = s // 2
    r_max = c - pad
    for i, f in enumerate((1.0, 0.68, 0.36)):
        r = int(r_max * f)
        d.ellipse([c - r, c - r, c + r, c + r], outline=(255, 255, 255, 150 + i * 40), width=max(4, s // 60))
    # 레이더 바늘
    d.pieslice([c - r_max, c - r_max, c + r_max, c + r_max], 300, 345, fill=(63, 183, 159, 170))
    # 개업(초록)·폐업(주황) 점
    dot = max(6, s // 22)
    d.ellipse([c + r_max * 0.38 - dot, c - r_max * 0.55 - dot, c + r_max * 0.38 + dot, c - r_max * 0.55 + dot],
              fill=(170, 255, 220, 255))
    d.ellipse([c - r_max * 0.55 - dot, c + r_max * 0.3 - dot, c - r_max * 0.55 + dot, c + r_max * 0.3 + dot],
              fill=(255, 160, 120, 255))
    d.ellipse([c - dot, c - dot, c + dot, c + dot], fill=(255, 255, 255, 255))
    return im.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(exist_ok=True)
    for name, size, mask in (("icon-192.png", 192, False), ("icon-512.png", 512, False),
                             ("maskable-512.png", 512, True), ("apple-180.png", 180, True)):
        p = OUT / name
        if not p.exists():
            draw(size, mask).save(p)
            print("만듦:", p.name)


if __name__ == "__main__":
    main()
