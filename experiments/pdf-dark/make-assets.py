"""Raster photograph (distinct colour patches + gradient) and two vector plots (matplotlib), for the fixtures."""
import sys
from PIL import Image
import matplotlib
matplotlib.use("pdf")
import matplotlib.pyplot as plt
import numpy as np

out = sys.argv[1]
# photograph: 8 patches of distinct colours in a 4x2 grid, plus a smooth gradient strip
patches = [(230, 30, 30), (30, 160, 60), (40, 70, 220), (250, 200, 20), (150, 40, 170), (20, 190, 200), (240, 240, 240), (20, 20, 20)]
W, H = 480, 240
img = Image.new("RGB", (W, H))
px = img.load()
for y in range(H):
    for x in range(W):
        if y < 180:
            px[x, y] = patches[(y // 90) * 4 + x // 120]
        else:
            t = x / (W - 1)
            px[x, y] = (int(255 * t), int(255 * (1 - t)), int(128 + 100 * np.sin(t * 6.28)))
img.save(f"{out}/asset-photo.png")

x = np.linspace(0, 10, 200)
for name, transparent in (("asset-plot", False), ("asset-plot-transparent", True)):
    fig, ax = plt.subplots(figsize=(3.2, 2.0))
    for k, c in enumerate(["#d62728", "#1f77b4", "#2ca02c", "#ff7f0e", "#9467bd"]):
        ax.plot(x, np.sin(x + k) * (1 + 0.1 * k), color=c, lw=1.5, label=f"s{k}")
    ax.set_xlabel("time (s)"); ax.set_ylabel("amplitude"); ax.legend(fontsize=6, ncol=3)
    ax.grid(True, color="#bbbbbb", lw=0.4)
    fig.tight_layout()
    fig.savefig(f"{out}/{name}.pdf", transparent=transparent)
    plt.close(fig)
