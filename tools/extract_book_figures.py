"""Extracts every figure of the Ship Real AI book PDF as a cropped, high-resolution PNG with its label.

The book's figures are vector drawings (not embedded pictures), so each one is rendered at 300 dpi and
cropped to the area between the text above it and its bold "Figure X.Y" caption below it.

  python3 tools/extract_book_figures.py book-source/Ship-Real-AI.pdf library-build

Writes library-build/figures/*.png, library-build/manifest.json and library-build/review.html
(a contact sheet to check every crop and label by eye).
"""
import html
import json
import os
import re
import sys

import fitz  # PyMuPDF
from PIL import Image, ImageChops

DPI = 300
PAD = 6  # points of white space kept around each figure


def chapters_of(doc):
    """Page → (number, title) from the big chapter-opener headings ("01" + title)."""
    starts = []
    for i, page in enumerate(doc):
        num, title = None, []
        for b in page.get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                for s in l["spans"]:
                    t = s["text"].strip()
                    if not t:
                        continue
                    if s["size"] > 50 and re.fullmatch(r"\d{2}|[A-Z]", t):
                        num = t.lstrip("0") or t
                    elif 23 < s["size"] < 25 and "Bold" in s["font"]:
                        title.append(t)
        if num and title:
            starts.append((i + 1, num, " ".join(title)))
    def lookup(pno):
        cur = ("", "")
        for p, n, t in starts:
            if p <= pno:
                cur = (n, t)
        return cur
    return lookup


def is_caption_block(b):
    lines = b.get("lines", [])
    if not lines:
        return False
    first = "".join(s["text"] for s in lines[0]["spans"]).strip()
    sp = lines[0]["spans"][0]
    return bool(re.match(r"^Figure \d+\.\d+\b", first)) and "Bold" in sp["font"] and sp["size"] < 9


def is_boundary_text(b, page_h):
    """Text that is NOT part of a figure: body text, headings, captions, running header, page number."""
    x0, y0, x1, y1 = b["bbox"]
    if y1 < 45 or y0 > page_h - 50:
        return True
    if is_caption_block(b):
        return True
    for l in b.get("lines", []):
        for s in l["spans"]:
            if not s["text"].strip():
                continue
            if s["size"] >= 22:
                return True
            if "IBMPlexSerif" in s["font"] and s["size"] >= 9.3:
                return True
    return False


def caption_text(b):
    lines = ["".join(s["text"] for s in l["spans"]).strip() for l in b["lines"]]
    full = " ".join(lines)
    m = re.match(r"^Figure (\d+\.\d+)\s*(.*)$", full)
    return m.group(1), re.sub(r"\s+", " ", m.group(2)).strip()


def first_sentence(text, limit=90):
    s = re.split(r"(?<=[.!?])\s", text, maxsplit=1)[0]
    return s if len(s) <= limit else s[: limit - 1].rstrip() + "…"


def trim_white(img):
    bg = Image.new(img.mode, img.size, (255, 255, 255))
    box = ImageChops.difference(img, bg).convert("L").point(lambda v: 255 if v > 8 else 0).getbbox()
    if not box:
        return img
    m = int(PAD * DPI / 72)
    x0, y0, x1, y1 = box
    return img.crop((max(0, x0 - m), max(0, y0 - m), min(img.width, x1 + m), min(img.height, y1 + m)))


def main(pdf, out):
    doc = fitz.open(pdf)
    chapter = chapters_of(doc)
    fig_dir = os.path.join(out, "figures")
    os.makedirs(fig_dir, exist_ok=True)
    manifest = []

    # The cover, as one image.
    cover = doc[0].get_pixmap(dpi=200)
    cover_file = "ship-real-ai-cover.png"
    cover.save(os.path.join(fig_dir, cover_file))
    manifest.append({"figure": "cover", "title": "Ship Real AI — book cover", "caption": "", "chapter": "Book", "page": 1, "file": cover_file, "ok": True})

    for pno, page in enumerate(doc, start=1):
        blocks = [b for b in page.get_text("dict")["blocks"] if b["type"] == 0]
        page_h = page.rect.height
        caps = sorted((b for b in blocks if is_caption_block(b)), key=lambda b: b["bbox"][1])
        if not caps:
            continue
        boundaries = [b["bbox"] for b in blocks if is_boundary_text(b, page_h)]
        figure_text = [b["bbox"] for b in blocks if not is_boundary_text(b, page_h)]
        drawings = [d["rect"] for d in page.get_drawings() if d["rect"].width < page.rect.width * 0.98 or d["rect"].height < page_h * 0.9]
        images = [page.get_image_bbox(img) for img in page.get_images(full=True)] if pno > 1 else []

        for cap in caps:
            num, text = caption_text(cap)
            cap_top = cap["bbox"][1]
            upper = max([bb[3] for bb in boundaries if bb[3] <= cap_top - 1] + [45])
            elems = [r for r in drawings if r.y0 >= upper - 1 and r.y1 <= cap_top + 1 and r.height < page_h * 0.9]
            elems += [fitz.Rect(bb) for bb in figure_text if bb[1] >= upper - 1 and bb[3] <= cap_top + 1]
            elems += [r for r in images if r.y0 >= upper - 1 and r.y1 <= cap_top + 1]
            ch_num, ch_title = chapter(pno)
            item = {
                "figure": num,
                "title": f"Fig {num} · {first_sentence(text)}",
                "caption": text,
                "chapter": f"Ch {ch_num} · {ch_title}" if ch_num else "",
                "page": pno,
                "file": None,
                "ok": False,
            }
            if elems:
                box = elems[0]
                for r in elems[1:]:
                    box = box | r
                clip = fitz.Rect(box.x0 - PAD, box.y0 - PAD, box.x1 + PAD, box.y1 + PAD) & page.rect
                if clip.width > 20 and clip.height > 20:
                    pix = page.get_pixmap(dpi=DPI, clip=clip, alpha=False)
                    img = trim_white(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
                    fname = f"fig-{num.replace('.', '-')}.png"
                    img.save(os.path.join(fig_dir, fname), optimize=True)
                    item.update(file=fname, ok=True, size=[img.width, img.height])
            manifest.append(item)

    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    def card(m):
        if m["file"]:
            img = '<img src="figures/%s">' % html.escape(m["file"])
        else:
            img = "<b>NOT CROPPED — placeholder</b>"
        return '<figure><div class="img">%s</div><figcaption><b>%s</b><br>%s · page %d</figcaption></figure>' % (
            img, html.escape(m["title"]), html.escape(m["chapter"]), m["page"])

    rows = "\n".join(card(m) for m in manifest)
    with open(os.path.join(out, "review.html"), "w", encoding="utf-8") as f:
        f.write(
            "<!doctype html><meta charset=utf-8><title>Ship Real AI figures — review</title>"
            "<style>body{font:13px system-ui;margin:24px;background:#f5f5f7}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px}"
            "figure{margin:0;background:#fff;border-radius:10px;padding:10px;box-shadow:0 1px 3px #0002}.img{height:220px;display:grid;place-items:center}"
            "img{max-width:100%;max-height:220px}figcaption{margin-top:8px;color:#424245}</style>"
            f"<h1>Ship Real AI — {len(manifest)} images</h1><main>{rows}</main>"
        )
    ok = sum(1 for m in manifest if m["ok"])
    print(f"{ok}/{len(manifest)} images cropped; {len(manifest) - ok} become placeholders")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
