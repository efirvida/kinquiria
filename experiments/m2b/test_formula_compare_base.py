import json
import unittest

from formula_compare_base import Parser, parse_eq, toks


class ComparatorTests(unittest.TestCase):
    def test_grouping_braces_are_ignored(self):
        self.assertEqual(parse_eq('r _ { \\epsilon } = { \\frac { r } { \\epsilon } }'),
                         ['eq', ['sub', 'r', 'epsilon'], ['frac', 'r', 'epsilon']])

    def test_delta_binds_to_symbol_before_call(self):
        self.assertEqual(Parser(toks('\\Delta v _ { \\theta } ( r )')).expr(),
                         ['call', ['delta', ['sub', 'v', 'theta']], 'r'])

    def test_no_algebraic_equivalence_is_applied(self):
        self.assertNotEqual(parse_eq('a = b c'), parse_eq('a = c b'))
        self.assertEqual(json.dumps(parse_eq('x = 2 \\pi r')),
                         json.dumps(['eq', 'x', ['mul', '2', 'pi', 'r']]))


if __name__ == '__main__':
    unittest.main()
