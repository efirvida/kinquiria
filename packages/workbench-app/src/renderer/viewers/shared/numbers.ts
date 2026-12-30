/** The lists of numbers that the server sends as text in base 64: they may be of many MB, so no number is turned one by one. */
export const bytesOf = (text: string): ArrayBuffer =>
  (Uint8Array as unknown as { fromBase64(text: string): Uint8Array<ArrayBuffer> }).fromBase64(text)
    .buffer;
export const floats = (text: string): Float32Array => new Float32Array(bytesOf(text));
export const doubles = (text: string): Float64Array => new Float64Array(bytesOf(text));
