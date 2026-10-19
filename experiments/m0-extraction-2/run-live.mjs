import { run } from '../m0-extraction/run-live.mjs';
import { caseDir, work } from './prepare.mjs';

// Parent-only launch: importing the shared runner does not consume the old attempt.
run({ caseDir, work }).catch(() => {
  console.error('Live case stopped: precondition or capture/verification failure. Do not retry or restage; inspect ignored evidence locally.');
  process.exitCode = 1;
});
