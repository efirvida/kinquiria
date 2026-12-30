/**
 * Whether code stops by itself when a number is not the expected one: what makes a known case say something when it ends
 * (ADR-0079 decision 5). A word in a comment or in a text is no assertion, one in a function that nothing calls never runs, and
 * an error that is raised can be about what goes in.
 */
const ASSERTS =
  /\bassert\b|\bassert_\w+\s*\(|\bassert[A-Z]\w*\s*\(|\bstopifnot\s*\(|\bexpect_\w+\s*\(|\braise\s+(?:AssertionError|SystemExit)\b|\b(?:sys\.)?exit\s*\(\s*(?!\)|0\s*\)|None\s*\))/;
/** These call the tests by their names. */
const RUNS_TESTS = /\b(?:unittest|pytest)\.main\s*\(/;

export function comparesByItself(code: string): boolean {
  const plain = code
    .replace(/("""|''')[\s\S]*?\1/g, '""')
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""')
    .replace(/#.*$/gm, "");
  const lines = plain.split("\n");
  const indent = (line: string) => /^\s*/.exec(line)?.[0].length ?? 0;
  const called = (name: string): boolean =>
    RUNS_TESTS.test(plain) ||
    [...plain.matchAll(/(\bdef\s+)?\b([A-Za-z_]\w*)\s*\(/g)].some(
      ([, defines, one]) => defines === undefined && one === name,
    );
  return lines.some((line, at) => {
    if (!ASSERTS.test(line)) return false;
    let depth = indent(line);
    for (let above = at - 1; above >= 0 && depth > 0; above--) {
      const text = lines[above] as string;
      if (text.trim() === "" || indent(text) >= depth) continue;
      depth = indent(text);
      const name = /^\s*(?:async\s+)?def\s+(\w+)/.exec(text)?.[1];
      if (name !== undefined && !called(name)) return false;
    }
    return true;
  });
}
