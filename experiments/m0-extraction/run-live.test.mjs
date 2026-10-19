import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { captureCommand } from './run-live.mjs';

const options = { encoding: 'utf8', shell: false, timeout: 1500, killSignal: 'SIGKILL', maxBuffer: 65536 };

test('headless child receives empty EOF before emitting its header; no model or retry', async () => {
  const capture = await captureCommand(process.execPath, ['-e', `
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', chunk => { input += chunk; });
    process.stdin.on('end', () => {
      if (input !== '') process.exitCode = 9;
      process.stdout.write('header\\n');
      process.stderr.write('eof\\n');
    });
    process.stdin.resume();
  `], options);
  assert.equal(capture.error, null, 'child must exit normally, not time out waiting for stdin');
  assert.equal(capture.stdout, 'header\n');
  assert.equal(capture.stderr, 'eof\n');
});

test('previous argument boundaries, exact stdout/stderr and nonzero status are preserved', async () => {
  const args = ['space argument', '$(not-a-shell)', 'quote" and newline\n'];
  const argv = ['-e', `
    process.stdout.write(JSON.stringify(process.argv.slice(1)) + '\\n');
    process.stderr.write('diagnostic\\n');
    process.exitCode = 7;
  `, ...args];
  // Differential control: the previous callback-based execFile capture, without EOF.
  const previous = await new Promise((resolve) => {
    execFile(process.execPath, argv, options, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
  });
  const capture = await captureCommand(process.execPath, argv, options);
  const observable = ({ error, stdout, stderr }) => ({ code: error?.code, signal: error?.signal, killed: error?.killed, stdout, stderr });
  assert.deepEqual(observable(capture), observable(previous));
  assert.equal(capture.error?.code, 7);
  assert.equal(capture.error?.signal, null);
  assert.equal(capture.error?.killed, false);
  assert.equal(capture.stdout, `${JSON.stringify(args)}\n`);
  assert.equal(capture.stderr, 'diagnostic\n');
});
