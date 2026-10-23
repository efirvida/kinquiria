#!/usr/bin/env node
import { main } from "./cli.js";

// A reader that stops early (`research handoff | head`) closes the pipe; stop
// writing and keep the command's exit code instead of crashing on EPIPE.
let closed = false;
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error;
  closed = true;
});

process.exitCode = await main(process.argv.slice(2), {
  out: (text) => {
    if (!closed) process.stdout.write(text);
  },
  err: (text) => process.stderr.write(text),
  cwd: process.cwd(),
});
