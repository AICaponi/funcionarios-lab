#!/usr/bin/env python3
"""Codifica os quadros PNG capturados (capture.js) em MP4 H.264 (yuv420p, faststart).

Uso: python tools/animacao/build_mp4.py <pasta_quadros> <saida.mp4> [--fps 15] [--crf 19]
Requer: pip install imageio-ffmpeg  (traz um ffmpeg estático; nada de instalação no sistema).
"""
import argparse
import glob
import os
import subprocess
import sys
import time

import imageio_ffmpeg


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("frames_dir")
    ap.add_argument("out")
    ap.add_argument("--fps", type=int, default=15)
    ap.add_argument("--crf", type=int, default=19)
    a = ap.parse_args()

    pattern = os.path.join(a.frames_dir, "f_%05d.png")
    if not glob.glob(os.path.join(a.frames_dir, "f_*.png")):
        print("Nenhum quadro encontrado em", a.frames_dir)
        sys.exit(1)
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    cmd = [
        ffmpeg, "-y", "-loglevel", "error", "-framerate", str(a.fps), "-i", pattern,
        "-c:v", "libx264", "-preset", "medium", "-crf", str(a.crf), "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", "-an", a.out,
    ]
    t0 = time.time()
    subprocess.run(cmd, check=True)
    size_mb = os.path.getsize(a.out) / (1024 * 1024)
    print(f"{os.path.basename(a.out)}: MP4 H.264 {a.fps}fps, {size_mb:.2f} MB, {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
