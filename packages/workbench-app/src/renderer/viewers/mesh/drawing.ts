import { type Camera, matrixOf } from "./camera";
import { RAMP, RAMP_PARTS } from "./ramp";

/** The lists of `mesh.open` and `mesh.cut`, as numbers. */
export interface Shape {
  readonly positions: Float32Array;
  readonly triangles: Uint32Array;
  readonly edges: Uint8Array;
  readonly lines: Uint32Array;
}
export interface Values {
  readonly numbers: Float32Array;
  readonly on: "points" | "cells";
}

const bytesOf = (text: string): ArrayBuffer =>
  Uint8Array.from(atob(text), (one) => one.charCodeAt(0)).buffer;
export const floats = (text: string): Float32Array => new Float32Array(bytesOf(text));
export const shapeOf = (said: {
  positions: string;
  triangles: string;
  edges: string;
  lines: string;
}): Shape => ({
  positions: floats(said.positions),
  triangles: new Uint32Array(bytesOf(said.triangles)),
  edges: new Uint8Array(bytesOf(said.edges)),
  lines: new Uint32Array(bytesOf(said.lines)),
});

/** Each triangle has its own three corners: a number of its cell is of it alone, and its sides can be told apart. */
const EACH = 5;
export function cornersOf({ positions, triangles, edges }: Shape, values?: Values): Float32Array {
  const out = new Float32Array(triangles.length * EACH);
  for (let i = 0; i < triangles.length; i++) {
    const point = triangles[i] ?? 0;
    const face = Math.floor(i / 3);
    out[i * EACH] = positions[point * 3] ?? 0;
    out[i * EACH + 1] = positions[point * 3 + 1] ?? 0;
    out[i * EACH + 2] = positions[point * 3 + 2] ?? 0;
    out[i * EACH + 3] = values?.numbers[values.on === "cells" ? face : point] ?? Number.NaN;
    out[i * EACH + 4] = edges[face] ?? 0;
  }
  return out;
}
/** The ends of the lines; of a mesh of points alone, every point. */
export function endsOf({ positions, triangles, lines }: Shape, values?: Values): Float32Array {
  const bare = lines.length === 0 && triangles.length === 0;
  const count = bare ? positions.length / 3 : lines.length;
  const out = new Float32Array(count * EACH);
  for (let i = 0; i < count; i++) {
    const point = bare ? i : (lines[i] ?? 0);
    const of =
      values?.on === "cells" ? (bare ? i : triangles.length / 3 + Math.floor(i / 2)) : point;
    out.set(positions.subarray(point * 3, point * 3 + 3), i * EACH);
    out[i * EACH + 3] = values?.numbers[of] ?? Number.NaN;
  }
  return out;
}

const VERTEX = `#version 300 es
layout(location = 0) in vec3 place;
layout(location = 1) in float number;
layout(location = 2) in float sides;
uniform mat4 view;
uniform float dot_size;
out vec3 at;
out vec3 corner;
out float value;
flat out float none;
flat out int marked;
void main() {
  gl_Position = view * vec4(place, 1.0);
  gl_PointSize = dot_size;
  at = place;
  int k = gl_VertexID % 3;
  corner = vec3(k == 0, k == 1, k == 2);
  bool missing = isnan(number) || isinf(number);
  value = missing ? 0.0 : number;
  none = missing ? 1.0 : 0.0;
  marked = int(sides);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 at;
in vec3 corner;
in float value;
flat in float none;
flat in int marked;
uniform mat3 turn;
uniform vec3 ramp[9];
uniform vec2 range;
uniform vec3 bare;
uniform vec3 side;
uniform bool coloured;
uniform bool faces;
uniform bool sides_seen;
uniform int cut_axis;
uniform float cut_at;
out vec4 colour;
void main() {
  if (cut_axis >= 0 && at[cut_axis] > cut_at) discard;
  vec3 paint = bare;
  if (coloured && none < 0.5) {
    float far = clamp((value - range.x) / max(range.y - range.x, 1e-30), 0.0, 1.0) * 8.0;
    int step_at = min(int(far), 7);
    paint = mix(ramp[step_at], ramp[step_at + 1], far - float(step_at));
  }
  if (faces) {
    vec3 normal = normalize(turn * cross(dFdx(at), dFdy(at)));
    paint *= 0.62 + 0.38 * abs(normal.z);
    if (sides_seen) {
      vec3 change = max(fwidth(corner), vec3(1e-9));
      vec3 away = corner / change;
      // Of cells of a few pixels only the sides would be seen, and they would darken the colours that are read.
      float wide = 1.0 / max(change.x, max(change.y, change.z));
      float least = 1e9;
      if ((marked & 1) != 0) least = min(least, away.z);
      if ((marked & 2) != 0) least = min(least, away.x);
      if ((marked & 4) != 0) least = min(least, away.y);
      paint = mix(paint, side, 0.55 * smoothstep(3.0, 9.0, wide) * (1.0 - smoothstep(0.4, 1.2, least)));
    }
  }
  colour = vec4(paint, 1.0);
}`;

export interface Scene {
  readonly camera: Camera;
  readonly radius: number;
  /** The least and the greatest of the numbers; absent, it has no colours. */
  readonly range?: { readonly min: number; readonly max: number } | undefined;
  /** Whether the sides of the cells are drawn. */
  readonly sides: boolean;
  /** Where it is cut, from the middle of the mesh. */
  readonly cut?: { readonly axis: 0 | 1 | 2; readonly at: number } | undefined;
}

type Part = "corners" | "ends" | "cut";
const PARTS: readonly Part[] = ["corners", "ends", "cut"];

/** Draws a mesh in a canvas; `undefined` when this computer cannot. */
export function drawingIn(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: true, alpha: true });
  if (gl === null) return undefined;
  const made = (kind: number, source: string): WebGLShader | null => {
    const shader = gl.createShader(kind);
    if (shader === null) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = gl.createProgram();
  for (const shader of [made(gl.VERTEX_SHADER, VERTEX), made(gl.FRAGMENT_SHADER, FRAGMENT)])
    if (shader !== null) gl.attachShader(program, shader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return undefined;
  const place = (name: string) => gl.getUniformLocation(program, name);
  const places = {
    view: place("view"),
    dot: place("dot_size"),
    turn: place("turn"),
    ramp: place("ramp"),
    range: place("range"),
    bare: place("bare"),
    side: place("side"),
    coloured: place("coloured"),
    faces: place("faces"),
    sides: place("sides_seen"),
    axis: place("cut_axis"),
    at: place("cut_at"),
  };
  const held = Object.fromEntries(
    PARTS.map((part) => {
      const array = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (const [at, size, from] of [
        [0, 3, 0],
        [1, 1, 3],
        [2, 1, 4],
      ] as const) {
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, EACH * 4, from * 4);
      }
      return [part, { array, buffer, count: 0 }];
    }),
  ) as Record<Part, { array: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }>;
  let dots = false;

  /** A colour of the page, as the browser reads it. */
  const colour = (name: string): Float32Array => {
    const probe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const asked = document.createElement("i");
    asked.style.color = `var(${name})`;
    canvas.after(asked);
    if (probe !== null) probe.fillStyle = getComputedStyle(asked).color;
    asked.remove();
    probe?.fillRect(0, 0, 1, 1);
    const [red = 128, green = 128, blue = 128] = probe?.getImageData(0, 0, 1, 1).data ?? [];
    return Float32Array.of(red / 255, green / 255, blue / 255);
  };
  let colours = { bare: colour("--mesh-bare"), side: colour("--ink") };

  return {
    put(part: Part, numbers: Float32Array | undefined, points = false): void {
      const one = held[part];
      gl.bindBuffer(gl.ARRAY_BUFFER, one.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, numbers ?? new Float32Array(0), gl.STATIC_DRAW);
      one.count = (numbers?.length ?? 0) / EACH;
      if (part === "ends") dots = points;
    },
    /** The page is light or dark now. */
    recolour(): void {
      colours = { bare: colour("--mesh-bare"), side: colour("--ink") };
    },
    draw(
      { camera, radius, range, sides, cut }: Scene,
      width: number,
      height: number,
      onPaper = false,
    ): void {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      // biome-ignore lint/correctness/useHookAtTopLevel: it is of WebGL, and no hook.
      gl.useProgram(program);
      const view = matrixOf(camera, radius, width, height);
      gl.uniformMatrix4fv(places.view, false, view);
      // Light comes from the person: only how each face is turned to them counts, and every axis has the same scale.
      const seen = matrixOf({ ...camera, near: 1, aside: [0, 0] }, 1, 1, 1);
      gl.uniformMatrix3fv(
        places.turn,
        false,
        [0, 1, 2].flatMap((column) => {
          const [x = 0, y = 0, z = 0] = seen.subarray(column * 4, column * 4 + 3);
          return [x / 0.92, y / 0.92, (-z * 1.01) / 0.98];
        }),
      );
      gl.uniform3fv(places.ramp, RAMP_PARTS);
      gl.uniform2f(places.range, range?.min ?? 0, range?.max ?? 1);
      gl.uniform3fv(places.bare, colours.bare);
      gl.uniform3fv(places.side, onPaper ? Float32Array.of(0.1, 0.1, 0.1) : colours.side);
      gl.uniform1i(places.coloured, range === undefined ? 0 : 1);
      gl.uniform1i(places.sides, sides ? 1 : 0);
      gl.uniform1f(places.dot, 3 * devicePixelRatio);
      gl.uniform1i(places.axis, cut?.axis ?? -1);
      gl.uniform1f(places.at, cut?.at ?? 0);
      const show = (part: Part, how: number, faces: boolean) => {
        const { array, count } = held[part];
        if (count === 0) return;
        gl.uniform1i(places.faces, faces ? 1 : 0);
        gl.bindVertexArray(array);
        gl.drawArrays(how, 0, count);
      };
      show("corners", gl.TRIANGLES, true);
      show("ends", dots ? gl.POINTS : gl.LINES, false);
      if (cut === undefined) return;
      // The plane itself is where the cut is, and is all drawn.
      gl.uniform1i(places.axis, -1);
      show("cut", gl.TRIANGLES, true);
    },
    end(): void {
      for (const { array, buffer } of Object.values(held)) {
        gl.deleteVertexArray(array);
        gl.deleteBuffer(buffer);
      }
      gl.deleteProgram(program);
    },
  };
}
export type Drawing = NonNullable<ReturnType<typeof drawingIn>>;

/** The view as it goes on paper: on white, with the colours and what they are under it. A PNG, in base 64. */
export function pictureOf(
  view: HTMLCanvasElement,
  key?: { readonly name: string; readonly from: string; readonly to: string },
): string {
  const page = document.createElement("canvas");
  const size = Math.max(14, Math.round(view.width / 55));
  const foot = key === undefined ? 0 : size * 4;
  page.width = view.width;
  page.height = view.height + foot;
  const pen = page.getContext("2d");
  if (pen === null) return "";
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, page.width, page.height);
  pen.drawImage(view, 0, 0);
  if (key !== undefined) {
    const wide = Math.round(page.width * 0.36);
    const left = Math.round((page.width - wide) / 2);
    const top = view.height + size * 2;
    const shade = pen.createLinearGradient(left, 0, left + wide, 0);
    RAMP.forEach((one, at) => {
      shade.addColorStop(at / (RAMP.length - 1), one);
    });
    pen.fillStyle = shade;
    pen.fillRect(left, top, wide, size);
    pen.fillStyle = "#1a1a1a";
    pen.font = `${size}px sans-serif`;
    pen.textAlign = "center";
    pen.fillText(key.name, page.width / 2, top - size * 0.6);
    pen.textBaseline = "middle";
    pen.textAlign = "right";
    pen.fillText(key.from, left - size * 0.6, top + size / 2);
    pen.textAlign = "left";
    pen.fillText(key.to, left + wide + size * 0.6, top + size / 2);
  }
  return page.toDataURL("image/png").replace(/^data:[^,]*,/, "");
}
