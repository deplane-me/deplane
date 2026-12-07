# /// script
# dependencies = ["pillow"]
# ///
"""Deplane Server's app icon, from the square art in source.png.

macOS only rounds an icon made in Icon Composer; a plain PNG shows square in
the Dock. So this bakes in the shape every other Mac app has: on Apple's
1024 grid, an 824-point rounded square 100 points in from each edge, with the
template's soft shadow under it. Writes every size the asset catalog lists.

    uv run platforms/macos/icon/make-icon.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).parent
OUT = HERE.parent / "App/Assets.xcassets/AppIcon.appiconset"

CANVAS = 1024
BODY = 824
SCALE = 4  # drawn large, then scaled down, for smooth edges
SIZES = [16, 32, 64, 128, 256, 512, 1024]


def squircle(side: int) -> Image.Image:
    """The template's rounded square: corners 22.5% of the side (185 of 824)."""
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, side - 1, side - 1), round(side * 0.225), fill=255)
    return mask


def main() -> None:
    big, body = CANVAS * SCALE, BODY * SCALE
    inset = (big - body) // 2
    art = Image.open(HERE / "source.png").convert("RGBA").resize((body, body), Image.LANCZOS)
    mask = squircle(body)

    icon = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    # The template's shadow: black at 30%, 10 pt down, 10 pt blur.
    shadow = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    shadow.paste((0, 0, 0, 77), (inset, inset + 10 * SCALE), mask)
    icon = Image.alpha_composite(icon, shadow.filter(ImageFilter.GaussianBlur(10 * SCALE)))
    shaped = Image.new("RGBA", (body, body), (0, 0, 0, 0))
    shaped.paste(art, (0, 0), mask)
    icon.alpha_composite(shaped, (inset, inset))

    for size in SIZES:
        icon.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
    print(f"wrote {len(SIZES)} sizes to {OUT}")


if __name__ == "__main__":
    main()
