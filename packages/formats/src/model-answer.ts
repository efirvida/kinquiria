/**
 * The JSON object of a model's answer, among whatever else it says. Models close it badly in a known way: a comma and an opened
 * string before the last brace (`"reason":"…","}`), sometimes with a second, right one after. Undefined: there is none to read.
 */
export function answeredFields(answer: string): Record<string, unknown> | undefined {
  const cut = (from: number) => answer.slice(from, answer.lastIndexOf("}") + 1);
  const whole = cut(Math.max(0, answer.indexOf("{")));
  // What a string says is never changed: this is tried only on what is not JSON as it came.
  const closed = whole.replace(/,\s*(?:"\s*)?(?=[}\]])/g, "");
  const again = cut(answer.lastIndexOf("\n{") + 1);
  for (const text of [whole, closed, again]) {
    try {
      const value: unknown = JSON.parse(text);
      if (typeof value === "object" && value !== null && !Array.isArray(value))
        return value as Record<string, unknown>;
    } catch {
      // The next one.
    }
  }
  return undefined;
}
