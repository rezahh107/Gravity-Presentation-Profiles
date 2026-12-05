import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

// Capture before running each producer. Never stamp an already generated record.
export function captureRunIdentity() {
  return JSON.parse(execFileSync('php',[fileURLToPath(new URL('./run-evidence-identity.php',import.meta.url))],{encoding:'utf8'}));
}
export function producerIdentity(run,producer) {
  return {producer,run};
}
export function assertProducerIdentity(record,run,producer) {
  assert.deepEqual(record?.provenance,producerIdentity(run,producer),'WU21 evidence identity mismatch: '+producer);
}
