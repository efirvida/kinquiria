import unittest
import numpy as np
from PIL import Image, ImageDraw
import digitize as dz

XS = [0, 50, 100, 150, 200]
YS = [0.0, 0.5, 1.0, 1.5, 2.0]
X0, DX, Y0, DY = 140, 130, 520, 90  # px of tick 0 and spacing


def synth(squares=(), circles=()):
    im = Image.new("L", (900, 640), 255)
    d = ImageDraw.Draw(im)
    d.line([(100, 60), (100, 560)], fill=0, width=3)  # left axis
    d.line([(100, 560), (820, 560)], fill=0, width=3)  # bottom axis
    for i in range(5):
        x = X0 + DX * i
        d.line([(x, 562), (x, 574)], fill=0, width=3)
        y = Y0 - DY * i
        d.line([(86, y), (98, y)], fill=0, width=3)
    for (x, y) in squares:
        d.rectangle([x - 9, y - 9, x + 9, y + 9], outline=0, width=3)
    for (x, y) in circles:
        d.ellipse([x - 9, y - 9, x + 9, y + 9], outline=0, width=3)
    return np.asarray(im, dtype=float) / 255.0


class DigitizeTests(unittest.TestCase):
    def test_calibration_recovers_ticks(self):
        g = synth()
        ax = dz.find_axes(g)
        self.assertAlmostEqual(ax[0], 100, delta=1)
        self.assertAlmostEqual(ax[1], 560, delta=1)
        xt, yt = dz.find_ticks(g, ax)
        self.assertEqual(len(xt), 5); self.assertEqual(len(yt), 5)
        cal = dz.calibrate(xt, XS, yt, YS)
        self.assertLess(cal["x"]["rms_px"], 0.5); self.assertLess(cal["y"]["rms_px"], 0.5)
        self.assertAlmostEqual(cal["x"]["to_data"](X0 + DX * 2), 100, delta=0.3)

    def test_markers_located_and_kinds_separated(self):
        sq = [(300, 400), (500, 300)]; ci = [(420, 450), (620, 250)]
        g = synth(sq, ci)
        found = dz.detect_all(g, 17, thr=0.5)
        found_sq, found_ci = found["square"], found["circle"]
        for (x, y), (fx, fy) in zip(sorted(sq), sorted((p[0], p[1]) for p in found_sq)):
            self.assertLess(abs(x - fx) + abs(y - fy), 2.0)
        self.assertEqual(len(found_sq), 2); self.assertEqual(len(found_ci), 2)

    def test_point_uncertainty_reported_per_point(self):
        g = synth([(300, 400)], [])
        ax = dz.find_axes(g); xt, yt = dz.find_ticks(g, ax)
        cal = dz.calibrate(xt, XS, yt, YS)
        pts = dz.to_table(dz.detect_markers(g, "square", 17, thr=0.5), cal)
        self.assertEqual(len(pts), 1)
        self.assertGreater(pts[0]["u_x"], 0); self.assertGreater(pts[0]["u_y"], 0)

    def test_wrong_scale_assumption_is_representable(self):
        g = synth(); ax = dz.find_axes(g); xt, yt = dz.find_ticks(g, ax)
        cal = dz.calibrate(xt, XS, yt, YS, y_scale="log10", y_values_override=[1, 2, 3, 4, 5])
        self.assertEqual(cal["y"]["scale"], "log10")


if __name__ == "__main__":
    unittest.main()
