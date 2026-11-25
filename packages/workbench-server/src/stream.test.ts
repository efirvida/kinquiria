import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createWorkbenchServer } from "./server.js";
import { createFileStreamer, parseRange, type StreamResponse } from "./stream.js";
import { serveHttp } from "./transport-http.js";

const BYTES = Buffer.from(Array.from({ length: 1000 }, (_, index) => index % 251));

async function withProject(
  run: (ctx: {
    dir: string;
    outside: string;
    serve: ReturnType<typeof createFileStreamer>["serve"];
  }) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "wb-stream-"));
  const dir = join(root, "project");
  const outside = join(root, "outside");
  await mkdir(join(dir, "sub"), { recursive: true });
  await mkdir(join(dir, ".git"));
  await mkdir(outside);
  await writeFile(join(dir, "data.bin"), BYTES);
  await writeFile(join(dir, "sub", "p.png"), BYTES);
  await writeFile(join(dir, "empty.txt"), "");
  await writeFile(join(dir, ".git", "config"), "[core]\n");
  await writeFile(join(outside, "secret.txt"), "secret");
  try {
    await run({ dir, outside, serve: createFileStreamer({ projectDir: dir }).serve });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const bodyOf = async (response: StreamResponse): Promise<Buffer> => {
  const chunks: Buffer[] = [];
  if (response.body) for await (const chunk of response.body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

test("parseRange: one range, open ended, suffix; bad and unsatisfiable are told apart", () => {
  assert.deepEqual(parseRange("bytes=0-9", 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange("bytes=10-", 100), { start: 10, end: 99 });
  assert.deepEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
  assert.deepEqual(
    parseRange("bytes=90-5000", 100),
    { start: 90, end: 99 },
    "an end past the file is clamped",
  );
  assert.deepEqual(
    parseRange("bytes=-500", 100),
    { start: 0, end: 99 },
    "a suffix longer than the file is all of it",
  );
  assert.equal(parseRange(undefined, 100), undefined);
  assert.equal(parseRange("items=0-1", 100), undefined, "another unit is ignored, as the RFC says");
  for (const bad of [
    "bytes=100-",
    "bytes=5-2",
    "bytes=-0",
    "bytes=a-b",
    "bytes=",
    "bytes=0-1,5-6",
    "bytes=-",
    "bytes=1.5-2",
  ])
    assert.equal(parseRange(bad, 100), "unsatisfiable", bad);
  assert.equal(parseRange("bytes=0-0", 0), "unsatisfiable");
});

test("a whole file: 200, its length, MIME by format, nosniff, ranges accepted", async () => {
  await withProject(async ({ serve }) => {
    const response = await serve({ path: "sub/p.png" });
    assert.equal(response.status, 200);
    assert.equal(response.headers["Content-Type"], "image/png");
    assert.equal(response.headers["Content-Length"], "1000");
    assert.equal(response.headers["Accept-Ranges"], "bytes");
    assert.equal(response.headers["X-Content-Type-Options"], "nosniff");
    assert.match(response.headers["Content-Security-Policy"] ?? "", /default-src 'none'/);
    assert.deepEqual(await bodyOf(response), BYTES);
  });
});

test("MIME by format: known extensions by table, unknown as octet-stream", async () => {
  await withProject(async ({ dir, serve }) => {
    for (const [name, type] of [
      ["a.pdf", "application/pdf"],
      ["a.svg", "image/svg+xml"],
      ["a.mp4", "video/mp4"],
      ["a.wav", "audio/wav"],
      ["a.csv", "text/csv"],
      ["a.unknown", "application/octet-stream"],
    ] as const) {
      await writeFile(join(dir, name), "x");
      const response = await serve({ path: name });
      assert.equal(response.headers["Content-Type"], type, name);
      await bodyOf(response);
    }
  });
});

test("Range: 206 with Content-Range and exactly the bytes; open ended; suffix", async () => {
  await withProject(async ({ serve }) => {
    const part = await serve({ path: "data.bin", range: "bytes=100-199" });
    assert.equal(part.status, 206);
    assert.equal(part.headers["Content-Range"], "bytes 100-199/1000");
    assert.equal(part.headers["Content-Length"], "100");
    assert.deepEqual(await bodyOf(part), BYTES.subarray(100, 200));
    const tail = await serve({ path: "data.bin", range: "bytes=-10" });
    assert.equal(tail.headers["Content-Range"], "bytes 990-999/1000");
    assert.deepEqual(await bodyOf(tail), BYTES.subarray(990));
    const open = await serve({ path: "data.bin", range: "bytes=995-" });
    assert.deepEqual(await bodyOf(open), BYTES.subarray(995));
  });
});

test("Range: a bad range is 416 with the size and a short text", async () => {
  await withProject(async ({ serve }) => {
    for (const range of ["bytes=1000-", "bytes=500-100", "bytes=0-1,5-6", "bytes=zz"]) {
      const response = await serve({ path: "data.bin", range });
      assert.equal(response.status, 416, range);
      assert.equal(response.headers["Content-Range"], "bytes */1000");
      assert.equal(response.headers["Content-Type"], "text/plain; charset=utf-8");
      assert.equal((await bodyOf(response)).toString().includes("data.bin"), false);
    }
    assert.equal((await serve({ path: "empty.txt", range: "bytes=0-0" })).status, 416);
    const empty = await serve({ path: "empty.txt" });
    assert.equal(empty.status, 200);
    assert.equal((await bodyOf(empty)).length, 0);
  });
});

test("HEAD answers the headers and no body", async () => {
  await withProject(async ({ serve }) => {
    const response = await serve({ path: "data.bin", method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(response.headers["Content-Length"], "1000");
    assert.equal(response.body, undefined);
    assert.equal((await serve({ path: "data.bin", method: "POST" as "GET" })).status, 405);
  });
});

test("confinement: .., absolute, NUL, a path outside, a symlink at any level, .git, a folder, a missing file", async () => {
  await withProject(async ({ dir, outside, serve }) => {
    await symlink(join(outside, "secret.txt"), join(dir, "link.txt"));
    await symlink(outside, join(dir, "linkdir"));
    await symlink(join(dir, "data.bin"), join(dir, "sub", "inner-link.bin"));
    const status = async (path: string) => {
      const response = await serve({ path });
      await bodyOf(response);
      assert.equal(response.headers["Content-Type"], "text/plain; charset=utf-8", path);
      return response.status;
    };
    for (const path of ["../outside/secret.txt", "sub/../../outside/secret.txt", "a\0b", ""])
      assert.equal(await status(path), 400, JSON.stringify(path));
    for (const path of [join(outside, "secret.txt"), join(dir, "data.bin"), "/etc/passwd"])
      assert.equal(await status(path), 400, path);
    for (const path of ["link.txt", "linkdir/secret.txt", "sub/inner-link.bin"])
      assert.equal(await status(path), 403, path);
    for (const path of [".git/config", "sub/../.git/config"])
      assert.equal(await status(path), path.startsWith("sub") ? 400 : 403, path);
    assert.equal(await status("sub"), 404);
    assert.equal(await status("nope.bin"), 404);
    assert.equal(await status("data.bin/x"), 404);
  });
});

test("the error bodies name neither the path nor the project folder", async () => {
  await withProject(async ({ dir, serve }) => {
    for (const path of ["nope.bin", "../x", ".git/config"]) {
      const response = await serve({ path });
      const text = (await bodyOf(response)).toString("utf8");
      assert.equal(text.includes(dir), false);
      assert.equal(text.includes("nope.bin"), false);
    }
  });
});

// ---- the HTTP route of the browser build ----

const token = "t0ken-for-stream";

async function withHttp(run: (ctx: { origin: string }) => Promise<void>) {
  await withProject(async ({ dir }) => {
    const server = createWorkbenchServer({ projectDir: dir, now: () => new Date(0) });
    const http = await serveHttp(server, { token, projectDir: dir });
    try {
      await run({ origin: http.origin });
    } finally {
      await http.close();
      await server.close();
    }
  });
}

test("GET /files/<path> needs the token (query or bearer); wrong or missing is 401", () =>
  withHttp(async ({ origin }) => {
    assert.equal((await fetch(`${origin}/files/data.bin`)).status, 401);
    assert.equal((await fetch(`${origin}/files/data.bin?token=wrong`)).status, 401);
    assert.equal(
      (await fetch(`${origin}/files/data.bin`, { headers: { authorization: "Bearer wrong" } }))
        .status,
      401,
    );
    const ok = await fetch(`${origin}/files/data.bin?token=${token}`);
    assert.equal(ok.status, 200);
    assert.deepEqual(Buffer.from(await ok.arrayBuffer()), BYTES);
    const bearer = await fetch(`${origin}/files/data.bin`, {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(bearer.status, 200);
    await bearer.arrayBuffer();
  }));

test("over HTTP: Range gives 206 and Content-Range, a bad range 416, nosniff and the MIME type", () =>
  withHttp(async ({ origin }) => {
    const part = await fetch(`${origin}/files/sub/p.png?token=${token}`, {
      headers: { range: "bytes=10-19" },
    });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 10-19/1000");
    assert.equal(part.headers.get("content-type"), "image/png");
    assert.equal(part.headers.get("x-content-type-options"), "nosniff");
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), BYTES.subarray(10, 20));
    const bad = await fetch(`${origin}/files/data.bin?token=${token}`, {
      headers: { range: "bytes=2000-" },
    });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers.get("content-range"), "bytes */1000");
    await bad.arrayBuffer();
  }));

test("over HTTP: encoded .., a NUL, a malformed escape and .git are refused; the route is GET and HEAD only", () =>
  withHttp(async ({ origin }) => {
    // fetch resolves `%2e%2e` before sending; a raw request keeps the path exactly as an attacker would write it.
    const get = (path: string, init?: { method?: string }) =>
      new Promise<number>((resolve, reject) => {
        const url = new URL(origin);
        const probe = request(
          {
            host: url.hostname,
            port: url.port,
            method: init?.method ?? "GET",
            path: `/files/${path}?token=${token}`,
          },
          (response) => {
            response.resume();
            response.on("end", () => resolve(response.statusCode ?? 0));
          },
        );
        probe.on("error", reject);
        probe.end();
      });
    assert.equal(await get("%2e%2e/outside/secret.txt"), 400);
    assert.equal(await get("sub%2f..%2f..%2foutside%2fsecret.txt"), 400);
    assert.equal(await get("a%00b"), 400);
    assert.equal(await get("%E0%A4%A"), 400, "a malformed escape");
    assert.equal(await get(".git/config"), 403);
    assert.equal(await get("%2egit/config"), 403);
    assert.equal(await get("nope.bin"), 404);
    assert.equal(await get("data.bin", { method: "POST" }), 405);
    assert.equal(await get("data.bin", { method: "HEAD" }), 200);
  }));
