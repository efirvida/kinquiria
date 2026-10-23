import unittest
import evaluate as ev

ROWS = [{"x": 0.0, "y": 0.0, "u_x": 0.25, "u_y": 0.003},
        {"x": 100.0, "y": 1.0, "u_x": 0.25, "u_y": 0.003},
        {"x": 200.0, "y": 2.0, "u_x": 0.25, "u_y": 0.005}]


class ValueAtTests(unittest.TestCase):
    def test_level_beyond_detected_range_is_not_observed(self):
        cell = ev.value_at(ROWS, 202.5)
        self.assertEqual(cell, {"status": "not_observed", "level": 202.5, "range": [0.0, 200.0]})

    def test_level_within_end_point_uncertainty_uses_end_point(self):
        cell = ev.value_at(ROWS, 200.2)
        self.assertEqual(cell["status"], "observed")
        self.assertEqual(cell["value"], 2.0)
        self.assertAlmostEqual(cell["u"], 0.005 + 0.01 * 0.25)

    def test_interpolated_uncertainty_from_bracketing_points(self):
        cell = ev.value_at(ROWS, 150.0)
        self.assertEqual(cell["status"], "observed")
        self.assertAlmostEqual(cell["value"], 1.5)
        self.assertAlmostEqual(cell["u"], 0.5 * 0.003 + 0.5 * 0.005 + 0.01 * 0.25)


class DeviationTests(unittest.TestCase):
    def test_deviation_carries_propagated_uncertainty(self):
        d = ev.deviation({"status": "observed", "value": 1.28, "u": 0.004},
                         {"status": "observed", "value": 1.32, "u": 0.006})
        self.assertAlmostEqual(d["value"], (1.28 - 1.32) / 1.32 * 100)
        self.assertAlmostEqual(d["u"], 100 * (0.004 / 1.32 + 1.28 * 0.006 / 1.32 ** 2))

    def test_deviation_without_observation_is_not_observed(self):
        d = ev.deviation({"status": "observed", "value": 1.0, "u": 0.01}, {"status": "not_observed"})
        self.assertEqual(d, {"status": "not_observed"})


class CrossCheckTests(unittest.TestCase):
    T6 = {"beam": 2.31, "shell": 2.33, "deviation_pct": -0.56}

    def test_missing_observation_is_inconclusive_not_fail(self):
        cell = ev.cross_check({"status": "observed", "value": 2.3166, "u": 0.005},
                              {"status": "not_observed"}, self.T6, rounding=0.005, dev_tol_pp=1.0)
        self.assertEqual((cell["beam"], cell["shell"], cell["deviation"]), ("pass", "inconclusive", "inconclusive"))
        self.assertEqual(cell["outcome"], "inconclusive")

    def test_tolerance_uses_the_cells_own_uncertainty(self):
        beam = {"status": "observed", "value": 2.31, "u": 0.0}
        shell = {"status": "observed", "value": 2.33 + 0.009, "u": 0.005}
        cell = ev.cross_check(beam, shell, self.T6, rounding=0.005, dev_tol_pp=5.0)
        self.assertEqual(cell["shell"], "pass")
        cell = ev.cross_check(beam, {**shell, "u": 0.001}, self.T6, rounding=0.005, dev_tol_pp=5.0)
        self.assertEqual(cell["shell"], "fail")


class OutcomeTests(unittest.TestCase):
    def test_fail_dominates_then_inconclusive(self):
        self.assertEqual(ev.combine(["pass", "inconclusive", "fail"]), "fail")
        self.assertEqual(ev.combine(["pass", "inconclusive"]), "inconclusive")
        self.assertEqual(ev.combine(["pass", "pass"]), "pass")


class FrozenLevelTests(unittest.TestCase):
    def test_levels_come_from_the_frozen_reference(self):
        ref = {"cross_check_levels": {"design_pct": 99.77},
               "vector_truth": {"beam": [[0, 0], [202.558, 2.313]], "shell": [[0, 0], [202.558, 2.326]]}}
        self.assertEqual(ev.frozen_levels(ref), {"design": 99.77, "extreme": 202.558})


if __name__ == "__main__":
    unittest.main()
