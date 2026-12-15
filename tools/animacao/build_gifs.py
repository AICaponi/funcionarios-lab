#!/usr/bin/env python3
"""Monta um GIF animado a partir dos quadros PNG capturados por capture.js.

Uso: python tools/animacao/build_gifs.py <pasta_quadros> <saida.gif> [--fps 12] [--colors 128]
Requer Pillow (pip install pillow).
"""
import argparse
import glob
import os
import sys
import time

from PIL import Image


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("frames_dir")
    ap.add_argument("out")
    ap.add_argument("--fps", type=int, default=12)
    ap.add_argument("--colors", type=int, default=128)
    a = ap.parse_args()

    files = sorted(glob.glob(os.path.join(a.frames_dir, "f_*.png")))
    if not files:
        print("Nenhum quadro encontrado em", a.frames_dir)
        sys.exit(1)
    t0 = time.time()
    p_frames = []
    for f in files:
        im = Image.open(f).convert("RGB")
        # gráficos com cores chapadas: quantização adaptativa sem dithering fica limpa e leve
        p_frames.append(im.convert("P", palette=Image.Palette.ADAPTIVE, colors=a.colors, dither=Image.Dither.NONE))
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    duration = max(20, round(1000 / a.fps))
    p_frames[0].save(
        a.out, save_all=True, append_images=p_frames[1:], duration=duration, loop=0,
        optimize=True, disposal=1,
    )
    size_mb = os.path.getsize(a.out) / (1024 * 1024)
    print(f"{os.path.basename(a.out)}: {len(p_frames)} quadros, {duration}ms/quadro (~{a.fps}fps), {size_mb:.2f} MB, {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
