import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REQUIRED_PRINT_HOST_SEAM_GATES,
  REQUIRED_PRINT_QUALIFICATION_HARD_GATES,
  evaluatePrintHostSeamGates,
  evaluatePrintQualificationHardGates,
} from './print-dispatch-gate-validator.mjs';

const validHostSeam = () => ({
  hard_gates: Object.fromEntries(REQUIRED_PRINT_HOST_SEAM_GATES.map(key => [key, true])),
});

const validQualificationGates = () =>
  Object.fromEntries(REQUIRED_PRINT_QUALIFICATION_HARD_GATES.map(key => [key, true]));

test('accepts complete all-true boolean hostSeam hard_gates', () => {
  const verdict = evaluatePrintHostSeamGates(validHostSeam());
  assert.equal(verdict.valid, true);
  assert.deepEqual(verdict.problems, []);
});

test('rejects absent hostSeam or absent hard_gates', () => {
  for (const bad of [undefined, null, 'string', [], {}, { hard_gates: undefined }, { hard_gates: null }, { hard_gates: [] }]) {
    const verdict = evaluatePrintHostSeamGates(bad);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.length > 0);
  }
});

test('rejects empty hard_gates object (no vacuous every(Boolean) pass)', () => {
  const verdict = evaluatePrintHostSeamGates({ hard_gates: {} });
  assert.equal(verdict.valid, false);
  assert.ok(verdict.problems.some(p => p.includes('empty')));
  assert.equal(
    verdict.problems.filter(p => p.includes('missing required gate')).length,
    REQUIRED_PRINT_HOST_SEAM_GATES.length
  );
});

test('rejects omission of any single required hostSeam gate', () => {
  for (const omitted of REQUIRED_PRINT_HOST_SEAM_GATES) {
    const candidate = validHostSeam();
    delete candidate.hard_gates[omitted];
    const verdict = evaluatePrintHostSeamGates(candidate);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.some(p => p.includes(`missing required gate ${omitted}`)));
  }
});

test('rejects non-boolean truthy gate values', () => {
  for (const truthyNonBoolean of ['true', 1, {}, ['true']]) {
    const candidate = validHostSeam();
    candidate.hard_gates.print_page_definition_observed = truthyNonBoolean;
    const verdict = evaluatePrintHostSeamGates(candidate);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.some(p => p.includes('non-boolean gate print_page_definition_observed')));
  }
});

test('rejects any gate with boolean false', () => {
  for (const failing of REQUIRED_PRINT_HOST_SEAM_GATES) {
    const candidate = validHostSeam();
    candidate.hard_gates[failing] = false;
    const verdict = evaluatePrintHostSeamGates(candidate);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.some(p => p.includes(`failed gate ${failing}=false`)));
  }
});

test('rejects unexpected extra gate keys', () => {
  const candidate = validHostSeam();
  candidate.hard_gates.unexpected_extra_gate = true;
  const verdict = evaluatePrintHostSeamGates(candidate);
  assert.equal(verdict.valid, false);
  assert.ok(verdict.problems.some(p => p.includes('unexpected gate unexpected_extra_gate')));
});

test('validates all 14 qualification hard gates with identical strictness', () => {
  assert.equal(evaluatePrintQualificationHardGates(validQualificationGates()).valid, true);
  assert.equal(evaluatePrintQualificationHardGates({}).valid, false);
  for (const key of REQUIRED_PRINT_QUALIFICATION_HARD_GATES) {
    const missing = validQualificationGates();
    delete missing[key];
    assert.equal(evaluatePrintQualificationHardGates(missing).valid, false);

    const nonBool = validQualificationGates();
    nonBool[key] = 1;
    assert.equal(evaluatePrintQualificationHardGates(nonBool).valid, false);

    const failing = validQualificationGates();
    failing[key] = false;
    assert.equal(evaluatePrintQualificationHardGates(failing).valid, false);
  }
});
