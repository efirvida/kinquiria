// (a) Reference: Float32 array in memory, brute-force dot product (vectors are unit length, so dot = cosine).

export const name = "memory";

export async function build({ dim, vectors }) {
  let data = Float32Array.from(vectors);
  let n = vectors.length / dim;
  return {
    name,
    async search(q, k) {
      const t = new TopK(k);
      for (let r = 0; r < n; r++) t.push(dot(data, r * dim, q, 0, dim), r);
      return t.result();
    },
    async add(vecs) {
      const next = new Float32Array(data.length + vecs.length);
      next.set(data);
      next.set(vecs, data.length);
      data = next;
      n += vecs.length / dim;
    },
    size: () => 0,
    close: async () => {},
  };
}

/** Keeps the k best (score, idx) pairs; ties go to the lower idx so every store orders alike. */
export class TopK {
  constructor(k) {
    this.k = k;
    this.s = [];
    this.i = [];
  }
  push(score, idx) {
    const { s, i, k } = this;
    if (s.length === k && score <= s[k - 1]) return;
    let p = s.length;
    while (p > 0 && s[p - 1] < score) p--;
    s.splice(p, 0, score);
    i.splice(p, 0, idx);
    if (s.length > k) (s.pop(), i.pop());
  }
  result() {
    return this.i.map((idx, n) => ({ idx, score: this.s[n] }));
  }
}

export function dot(a, ao, b, bo, dim) {
  let x = 0;
  for (let d = 0; d < dim; d++) x += a[ao + d] * b[bo + d];
  return x;
}
