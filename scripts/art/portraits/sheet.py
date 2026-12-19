#!/usr/bin/env python3
"""Contact sheet of portraits: python3 sheet.py OUT.png [id ...]   (needs Pillow)"""
import sys, os, glob
from PIL import Image, ImageDraw
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../ui/public/assets/characters/portraits")
ids = sys.argv[2:] or sorted(os.path.basename(f)[:-5] for f in glob.glob(d + "/*.webp"))
cols = 10; S = 160; rows = (len(ids) + cols - 1) // cols
sheet = Image.new("RGB", (cols * S, rows * (S + 14)), "white"); dr = ImageDraw.Draw(sheet)
for i, n in enumerate(ids):
    im = Image.open(f"{d}/{n}.webp").convert("RGB").resize((S, S)); x, y = (i % cols) * S, (i // cols) * (S + 14)
    sheet.paste(im, (x, y)); dr.text((x + 3, y + S + 1), n, fill="black")
sheet.save(sys.argv[1]); print(len(ids))
