/** What every remote service has to keep (ADR-0108 decision 13), and that a new one needs nothing outside of its plugin. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createComputers } from "../computers.js";
import { COMPUTERS_METHODS, type FarJob } from "../computers-methods.js";
import type { FarPlace } from "../far-place.js";
import { validate } from "../schema.js";
import { colabService } from "./colab.js";
import { servicesOf } from "./registry.js";
import type { RemoteService } from "./service.js";
import { sshService } from "./ssh.js";

const OWN = tmpdir();
const NO_QUEUES = { queues: [], jobs: [], ended: new Map(), numberOf: new Map() };

/** A service that is only of this test: PBS in a pretend cloud, with a field of its own. Nothing else knows of it. */
function pretend(project: string): RemoteService {
  const sent = new Map<string, FarJob["name"]>();
  const place: FarPlace = {
    mostSentBytes: 10,
    look: async () => ({
      version: "1",
      folder: "/w",
      queues: [{ name: "small", freeNodes: 1, cores: 8, memoryGb: 16, gpus: 0 }],
    }),
    makeFolder: async () => true,
    async ask(_name, ours) {
      return {
        ...NO_QUEUES,
        queues: [{ name: "small", freeNodes: 1, cores: 8, memoryGb: 16, gpus: 0 }],
        ended: new Map(
          ours.map(({ job }) => [
            String(job.number),
            { number: "7", ok: true, seconds: 3, endedAt: "2026-12-29T10:00:00.000Z" },
          ]),
        ),
        stage: () => ({ part: "script", code: 0 }),
        printed: () => "hello",
        files: () => [{ path: "made.txt", bytes: 2, changed: 1 }],
      };
    },
    async deliver(_name, { job }) {
      sent.set(job.id, job.name);
      return { number: "7" };
    },
    stop: async () => true,
    async bring(_name, _job, _folder, paths, into) {
      for (const path of paths) await writeFile(join(into, path), "ok");
      return undefined;
    },
  };
  return {
    offer: {
      id: "pretend",
      name: "Pretend cloud",
      note: "",
      needs: [],
      fields: [{ id: "token", label: "Token", example: "", is: "needed" }],
    },
    backends: [
      {
        kind: "pretend-pbs",
        guide: "It is not real.",
        traits: {
          runsOn: "queues",
          program: "PBS",
          voice: "The cloud",
          holder: "Nobody",
          takesEnvironment: false,
          about: "",
        },
        place,
      },
    ],
    check(settings) {
      if (settings.token !== "abc") throw new Error(`wrong token in ${project}`);
      return settings;
    },
  };
}

const ALL: readonly RemoteService[] = [
  sshService({ env: {}, home: OWN }),
  colabService({ env: {}, configDir: OWN, keepDir: OWN }),
  pretend(OWN),
];

describe("a remote service", () => {
  for (const service of ALL)
    it(`${service.offer.name} says of itself what the interface and the agent need`, () => {
      const { offer, backends } = service;
      const list = { stays: false, computers: [], services: [offer] };
      assert.deepEqual(validate(COMPUTERS_METHODS["computers.list"].result, list), []);
      assert.ok(backends.length > 0);
      for (const { kind, guide, place, traits } of backends) {
        assert.match(kind, /^[a-z][a-z-]*$/);
        assert.ok(guide.length > 0, "the agent is told how it is used");
        assert.ok(place.mostSentBytes > 0);
        assert.equal(
          place.environments !== undefined,
          traits.takesEnvironment,
          "what it says it takes is what it can send",
        );
      }
      // Something is written, or there is only one of it: else nobody could say which.
      assert.ok(offer.fields.some(({ is }) => is === "needed") || offer.only !== undefined);
      const ids = offer.fields.map(({ id }) => id);
      assert.equal(new Set(ids).size, ids.length);
    });

  it("has a kind that no other has", () => {
    const kinds = ALL.flatMap(({ backends }) => backends.map(({ kind }) => kind));
    assert.equal(new Set(kinds).size, kinds.length);
  });

  it("is used from the first question to the last with nothing written for it outside of its plugin", async () => {
    const own = mkdtempSync(join(tmpdir(), "kq-services-"));
    const projectDir = join(own, "project");
    await mkdir(projectDir, { recursive: true });
    await writeFile(join(projectDir, "a.py"), "print(1)\n");
    const configDir = join(own, "settings");
    const options = {
      projectDir,
      configDir,
      now: () => new Date(),
      code: async (path: string) => ({ name: path, parts: [{ source: "print(1)\n" }] }) as never,
      files: async () => [],
      changed: () => undefined,
      emit: () => undefined,
    };
    const computers = createComputers({ ...options, services: servicesOf([pretend(own)]) });
    const add = { service: "pretend", name: "Mine", folder: "/w", before: "" };
    try {
      await assert.rejects(computers.add({ ...add, settings: { token: "no" } }), /wrong token/);
      await computers.add({ ...add, settings: { token: "abc" } });
      const asks = { queue: "small", maxSeconds: 60, cores: 1, memoryGb: 1, gpus: 0 };
      const job = { computer: "Mine", path: "a.py", name: "One", before: "", files: [], ...asks };
      const { id } = await computers.send(job);
      for (let state = ""; state !== "finished"; ) {
        await new Promise((done) => setTimeout(done, 20));
        state = computers.job(id).job.state;
        assert.ok(["sending", "waiting", "running", "finished"].includes(state), state);
      }
      const { traits, files } = computers.job(id).job;
      assert.deepEqual([traits.program, files.length], ["PBS", 1]);
      await computers.bring({ id, paths: ["made.txt"] });
      assert.equal(await readFile(join(projectDir, "made.txt"), "utf8"), "ok");
      await assert.rejects(computers.send({ ...job, environment: true }), /its own Python/);
      computers.close();

      // Without its plugin it is not shown, and it is not lost: what is kept of it stays for the day it comes back.
      const without = createComputers({ ...options, services: servicesOf(ALL.slice(0, 1)) });
      assert.deepEqual(without.list().computers, []);
      assert.equal(without.job(id).job.traits.program, "PBS");
      without.remove("another");
      without.close();
      assert.match(readFileSync(join(configDir, "computers.json"), "utf8"), /pretend-pbs/);
    } finally {
      computers.close();
      rmSync(own, { recursive: true, force: true });
    }
  });

  it("reads the computers and the jobs of before there were services", async () => {
    const own = mkdtempSync(join(tmpdir(), "kq-services-"));
    const configDir = join(own, "settings");
    await mkdir(configDir, { recursive: true });
    const old = { folder: "/w", before: "", version: "1" };
    await writeFile(
      join(configDir, "computers.json"),
      JSON.stringify({
        computers: [
          { ...old, name: "me@old.example.org" },
          { ...old, kind: "ssh", name: "Tower", connection: { host: "tower", port: 2222 } },
        ],
      }),
    );
    const computers = createComputers({
      projectDir: own,
      configDir,
      now: () => new Date(),
      code: async () => ({}) as never,
      files: async () => [],
      changed: () => undefined,
      emit: () => undefined,
      services: servicesOf([sshService({ env: {}, home: own, program: "false" })]),
    });
    try {
      assert.deepEqual(
        computers.list().computers.map(({ computer: { line, traits } }) => [line, traits.runsOn]),
        [
          ["ssh me@old.example.org", "queues"],
          ["ssh -p 2222 tower", "machine"],
        ],
      );
    } finally {
      computers.close();
      rmSync(own, { recursive: true, force: true });
    }
  });
});
