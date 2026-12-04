"""Pack the approved Numori part sheets, calibrated against their assembled first panel.

Run with Python 3 and Pillow. Positions, joints and bow anchors use the game's
192 px bind frame. Source PNGs are immutable inputs and never shipped to the renderer.
Use --wizard to build the standalone wizard atlas.
"""
import argparse
import json
from pathlib import Path
from typing import NamedTuple

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "assets" / "source" / "actors"
CELL = 192
FOOT = (96, 168)
RESAMPLE = Image.Resampling.LANCZOS

# The reference in the upper-left is wider than one quarter of the sheet.
# These are generously spaced panels; alpha determines the artwork bounds.
PANELS = {
    "body": (403, 5, 731, 455),
    "weapon": (741, 5, 1080, 455),
    "extra": (1086, 5, 1448, 455),
    "leftHand": (0, 470, 362, 716),
    "rightHand": (362, 470, 724, 716),
    "legL": (724, 470, 1086, 716),
    "legR": (1086, 470, 1448, 716),
    "bag": (1086, 730, 1448, 1086),
}


class Part(NamedTuple):
    """Bind-frame position, default aspect ratio, and joint."""

    panel: str
    at: tuple
    width: int
    pivot: tuple
    parent: str | None = "body"
    angle: float = 0
    height: int | None = None
    top_slope: float = 0
    detail_shift: tuple[int, int, int] | None = None
    top_height: int | None = None


class Face(NamedTuple):
    """Register all expressions at the same height and midpoint of the cheeks."""

    cheek_x: tuple
    cheek_y: int
    at: tuple
    scale: float
    angle: float = 0
    scale_x: float | None = None


# Dictionary order is paint order, independent of joint inheritance.
ACTORS = {
    "shield": {
        "legL": Part("legL", (42, 141), 34, (65, 148)),
        "legR": Part("legR", (119, 142), 33, (128, 149)),
        "body": Part("body", (45, 47), 112, (96, 148), None),
        "face": Face((190, 550, 909), 939, (111, 90), .265),
        "armL": Part("leftHand", (32, 100), 32, (54, 111)),
        "hand": Part("rightHand", (116, 105), 27, (119, 115)),
        "weapon": Part("weapon", (96, 90), 76, (128, 119), "hand"),
    },
    "archer": {
        "legL": Part("legL", (34, 142), 32, (55, 148)),
        "legR": Part("legR", (93, 143), 30, (103, 148)),
        "body": Part("body", (20, 30), 105, (75, 147), None),
        "face": Face((196, 558, 904), 939, (56, 88), .163),
        "weapon": Part("weapon", (110, 47), 41, (145, 108), "hand"),
        "arrow": Part("extra", (56, 85), 111, (63, 107), "armL", 6),
        "armL": Part("leftHand", (36, 97), 35, (52, 110)),
        "hand": Part("rightHand", (131, 100), 20, (140, 109)),
    },
    "spear": {
        "legL": Part("legL", (49, 146), 26, (63, 153)),
        "legR": Part("legR", (74, 146), 26, (87, 153)),
        "body": Part("body", (46, 24), 52, (73, 148), None),
        "face": Face((184, 546, 906), 931, (74, 74), .19),
        "armL": Part("leftHand", (35, 108), 22, (49, 116)),
        "weapon": Part("weapon", (92, 10), 32, (108, 106), "hand"),
        "hand": Part("rightHand", (98, 96), 21, (99, 107)),
    },
    "charger": {
        "legL": Part("legL", (38, 145), 30, (60, 149)),
        "legR": Part("legR", (117, 145), 30, (124, 149)),
        "body": Part("body", (38, 71), 118, (98, 148), None),
        "weapon": Part("weapon", (71, 35), 73, (110, 84)),
        "face": Face((192, 549, 908), 937, (114, 128), .212),
        "armL": Part("leftHand", (26, 117), 31, (48, 129)),
        "hand": Part("rightHand", (140, 118), 28, (146, 130)),
    },
    "thrower": {
        "legL": Part("legL", (39, 138), 35, (59, 148)),
        "legR": Part("legR", (112, 139), 36, (126, 149)),
        "body": Part("body", (39, 50), 106, (94, 148), None),
        "face": Face((183, 542, 905), 933, (104, 88), .25),
        "armL": Part("rightHand", (136, 89), 26, (144, 103)),
        "weapon": Part("weapon", (12, 19), 65, (39, 77), "hand"),
        "hand": Part("leftHand", (24, 65), 29, (46, 87)),
    },
    "worker": {
        "legL": Part("legL", (48, 145), 26, (64, 151)),
        "legR": Part("legR", (82, 143), 29, (97, 151)),
        "body": Part("body", (34, 64), 92, (80, 147), None),
        "hat": Part("extra", (29, 42), 82, (77, 85), angle=12),
        "bag": Part("bag", (40, 113), 77, (78, 128), angle=-18),
        "face": Face((193, 551, 904), 935, (86, 114), .192),
        "armL": Part("leftHand", (25, 113), 26, (43, 121)),
        "weapon": Part("weapon", (105, 76), 57, (124, 125), "hand"),
        "hand": Part("rightHand", (115, 117), 23, (117, 127)),
    },
}

WIZARD_PANELS = {
    "body": (476, 0, 816, 478),
    "weapon": (822, 0, 1098, 478),
    "hat": (1100, 0, 1536, 478),
    "leftHand": (0, 480, 390, 725),
    "rightHand": (391, 480, 772, 725),
    "legL": (773, 480, 1150, 725),
    "legR": (1151, 480, 1536, 725),
    "cape": (1091, 739, 1536, 1024),
}

WIZARD_CAPE = Part("cape", (29, 99), 120, (111, 111), height=53, detail_shift=(69, 82, 11))

WIZARD = {
    "legL": Part("legL", (55, 147), 33, (71, 154), height=21),
    "legR": Part("legR", (102, 147), 33, (117, 154), height=21),
    "cape": WIZARD_CAPE,
    # The forehead overlaps the underside, leaving the brim visible at each temple.
    "hat": Part("hat", (26, 8), 125, (90, 74), height=93),
    "body": Part("body", (44, 72), 105, (96, 148), None, height=82, top_slope=9),
    "face": Face((194, 554, 906), 908, (108, 97), .185, angle=6.5, scale_x=.214),
    # The clasp and collar stay in front while the cape falls behind the robe.
    "capeFront": WIZARD_CAPE._replace(parent="cape", top_height=26),
    "armL": Part("leftHand", (52, 111), 31, (70, 126), height=27),
    "weapon": Part("weapon", (129, 63), 40, (142, 115), "hand", angle=-15, height=73),
    "hand": Part("rightHand", (129, 103), 25, (142, 115)),
}


def clean_panel(sheet, bounds):
    panel = sheet.crop(bounds)
    alpha = panel.getchannel("A")
    # Discard isolated low-alpha noise. Preserve the antialiased fringe
    # adjacent to genuine ink, including the disconnected blush and eyes.
    solid = alpha.point(lambda a: 255 if a >= 32 else 0)
    alpha = ImageChops.darker(alpha, solid.filter(ImageFilter.MaxFilter(5)))
    panel.putalpha(alpha)
    return panel


def face_layers(sheet, face):
    # A common source window around corresponding cheek landmarks keeps
    # eyes and mouth in place as their silhouettes change between states.
    variants = []
    scale_x = face.scale_x or face.scale
    center = (round(150 * scale_x), round(128 * face.scale))
    for x in face.cheek_x:
        panel = clean_panel(sheet, (x - 150, face.cheek_y - 128,
                                    x + 150, face.cheek_y + 80))
        size = (round(panel.width * scale_x), round(panel.height * face.scale))
        image = panel.resize(size, RESAMPLE)
        if face.angle:
            image = image.rotate(face.angle, Image.Resampling.BICUBIC, center=center)
        variants.append(image)
    union = variants[0].getchannel("A")
    for variant in variants[1:]:
        union = ImageChops.lighter(union, variant.getchannel("A"))
    bounds = union.getbbox()
    at = (face.at[0] - center[0] + bounds[0], face.at[1] - center[1] + bounds[1])
    return at, [variant.crop(bounds) for variant in variants]


def shift_detail(image, original, target, radius):
    """Rebalance the sides of a part while retaining the scale of its clasp."""
    width, height = image.size
    source_edges = (0, original - radius, original + radius, width)
    target_edges = (0, target - radius, target + radius, width)
    mesh = []
    for left, right, start, end in zip(
        source_edges, source_edges[1:], target_edges, target_edges[1:]
    ):
        mesh.append(((start, 0, end, height), (left, 0, left, height, right, height, right, 0)))
    return image.transform(image.size, Image.Transform.MESH, mesh, Image.Resampling.BICUBIC)


def pack_actors(actors, panels, atlas_size):
    atlas = Image.new("RGBA", atlas_size)
    x, y, row_height = 2, 2, 0

    def store(image):
        nonlocal x, y, row_height
        w, h = image.size
        if x + w + 2 > atlas.width:
            x, y, row_height = 2, y + row_height + 4, 0
        if y + h + 2 > atlas.height:
            raise ValueError("Part atlas overflow")
        atlas.paste(image, (x, y))
        rect = [x, y, w, h]
        x += w + 4
        row_height = max(row_height, h)
        return rect

    roles = {}
    string_pixel = None
    for role, parts in actors.items():
        with Image.open(SOURCE / f"{role}.png") as source:
            sheet = source.convert("RGBA")
        nodes = []
        for name, part in parts.items():
            if isinstance(part, Face):
                at, (neutral, attack, hurt) = face_layers(sheet, part)
                node = dict(id=name, parent="body", pivot=part.at, at=at, rect=store(neutral),
                            variants={"attack": store(attack), "hurt": store(hurt)})
            else:
                panel = clean_panel(sheet, panels[part.panel])
                cut = panel.crop(panel.getchannel("A").getbbox())
                if part.angle:
                    cut = cut.rotate(part.angle, Image.Resampling.BICUBIC, expand=True)
                    cut = cut.crop(cut.getchannel("A").getbbox())
                height = part.height or round(cut.height * part.width / cut.width)
                image = cut.resize((part.width, height), RESAMPLE)
                if part.top_slope:
                    # Raise the right forehead into the brim without lifting the hem off the boots.
                    left = -height * part.top_slope / (height - part.top_slope)
                    image = image.transform(
                        image.size,
                        Image.Transform.QUAD,
                        (0, left, 0, height, part.width, height, part.width, 0),
                        Image.Resampling.BICUBIC,
                    )
                if part.detail_shift:
                    image = shift_detail(image, *part.detail_shift)
                if part.top_height is not None:
                    image = image.crop((0, 0, image.width, part.top_height))
                node = dict(id=name, parent=part.parent, pivot=part.pivot,
                            at=part.at, rect=store(image))
            if role == "archer" and name == "weapon":
                node["tips"] = [[116, 52], [117, 145]]
            if role == "archer" and name == "arrow":
                node["nock"] = part.pivot
            nodes.append(node)
        roles[role] = nodes
        if role == "archer":
            # The two moving string segments reuse the shaft's brown ink.
            ink = sheet.getpixel((1260, 255))[:3] + (255,)
            px, py, _, _ = store(Image.new("RGBA", (5, 5), ink))
            string_pixel = [px + 2, py + 2, 1, 1]

    return atlas.crop((0, 0, atlas.width, y + row_height + 2)), roles, string_pixel


def generate():
    atlas, roles, string_pixel = pack_actors(ACTORS, PANELS, (512, 2048))
    atlas.save(ROOT / "assets" / "geometry-rig.webp", lossless=True, method=6)
    metadata = dict(cell=CELL, foot=FOOT, stringPixel=string_pixel, roles=roles)
    (ROOT / "rig-data.js").write_text(
        "// Generated by build_actor_rig.py from the approved Numori part sheets.\n"
        + "globalThis.NumoriRigData = " + json.dumps(metadata, indent=2) + ";\n",
        encoding="utf-8",
    )


def generate_wizard():
    atlas, roles, _ = pack_actors({"wizard": WIZARD}, WIZARD_PANELS, (256, 512))
    atlas.save(ROOT / "assets" / "wizard-rig.webp", lossless=True, method=6)
    (ROOT / "wizard-rig.generated.js").write_text(
        "// Generated by build_actor_rig.py --wizard from the approved wizard sheet.\n"
        + "globalThis.NumoriWizardRigData = "
        + json.dumps(dict(cell=CELL, foot=FOOT, roles=roles), indent=2) + ";\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wizard", action="store_true", help="Build only the standalone wizard atlas")
    if parser.parse_args().wizard:
        generate_wizard()
    else:
        generate()
