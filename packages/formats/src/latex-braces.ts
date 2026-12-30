/** The text from `start` (just after an opening brace) to its matching brace, or to the end. */
export function balanced(text: string, start: number): string {
  let depth = 1;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (char === "\\") index++;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return text.slice(start, index);
  }
  return text.slice(start);
}
