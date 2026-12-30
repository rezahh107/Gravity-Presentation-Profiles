import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ALLOWED_UPSTREAM_EXCEPTION_CODE,
  ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
  BOUNDED_UPSTREAM_CLAIM_BOUNDARY,
  CLEAN_RUNTIME_CLAIM_BOUNDARY,
  EXPECTED_CASE_IDS,
  EXPECTED_LIMITATION_CODE,
  executionIdentity,
} from './blocksy-qualification-completeness.mjs';

// Falsification uses the real positive qualification output as the baseline.
// No native Gravity Flow interactions are replaced or mocked.
const out = process.env.WU21_ARTIFACT_DIR;
assert.ok(out && process.env.GITHUB_WORKSPACE, 'Authentic CI runtime required');
const moduleFile = path.join(process.env.GITHUB_WORKSPACE,
  'tests/repro-evidence-lab/blocksy-qualification-completeness.mjs');
const qualificationFile = path.join(process.env.GITHUB_WORKSPACE,
  'tests/repro-evidence-lab/blocksy-free-inbox-qualification.mjs');
const evidenceFile = path.join(out, 'blocksy-extended-qualification.json');
const runnerFile = path.join(out, 'blocksy-extended-runner.json');
const original = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
const runner = JSON.parse(fs.readFileSync(runnerFile, 'utf8'));
const temp = fs.mkdtempSync(path.join(out, 'blocksy-completeness-falsification-'));
const records = [];
const clone = value => JSON.parse(JSON.stringify(value));
function check(label, evidence, execution, expectedExit, outcome = 'success') {
  const file = path.join(temp, label + '.json');
  const exit = path.join(temp, label + '-runner.json');
  if (evidence !== null) fs.writeFileSync(file, typeof evidence === 'string' ? evidence : JSON.stringify(evidence));
  if (execution !== null) fs.writeFileSync(exit, JSON.stringify(execution));
  const result = spawnSync(process.execPath, [moduleFile, '--gate', file, exit], {
    encoding: 'utf8', env: { ...process.env, GPP_BLOCKSY_STEP_OUTCOME: outcome }, timeout: 30000,
  });
  const accepted = result.status === 0;
  assert.equal(accepted, expectedExit === 0,
    label + ' gate verdict mismatch: ' + JSON.stringify({ status: result.status, output: result.stdout, error: result.stderr }));
  records.push({ label, expected_exit: expectedExit === 0 ? 0 : 'nonzero',
    observed_exit: result.status, gate_pass: accepted,
    reason_excerpt: String(result.stdout || result.stderr).slice(0, 1200) });
  console.log('BLOCKSY_COMPLETENESS_CONTROL_PASS ' + label + ' gate_exit=' + result.status);
}
assert.equal(original.cases.length, EXPECTED_CASE_IDS.length);
assert.equal(original.status, 'PASS');
assert.equal(runner.exit_code, 0);
check('A-authentic-positive', original, runner, 0);

const abort = spawnSync(process.execPath, [qualificationFile], {
  encoding: 'utf8', cwd: process.env.GITHUB_WORKSPACE,
  env: { ...process.env, GPP_BLOCKSY_INJECT_SOURCE_PROBE_FAILURE: '1' },
  timeout: 120000,
});
assert.notEqual(abort.status, 0, 'B: source-probe early abort returned zero exit');
const aborted = JSON.parse(fs.readFileSync(path.join(out, 'blocksy-extended-qualification-source-negative.json'), 'utf8'));
assert.equal(aborted.cases.length, 0, 'B: test mutated later than the source probe');
assert.ok(aborted.errors.some(e => e.error.includes('BLOCKSY_SOURCE_PROBE_CONTROLLED_FAILURE')),
  'B: controlled source probe error missing from diagnostic evidence');
assert.notEqual(aborted.status, 'PASS', 'B: zero-case abort reported PASS');
check('B-source-abort', aborted,
  { execution_identity: executionIdentity(), exit_code: abort.status, log_exit_code: 0 }, 1, 'failure');

const missingCase = clone(original);
missingCase.cases.pop();
check('C-missing-expected-case-with-forged-PASS', missingCase, runner, 1);

const duplicateCase = clone(original);
duplicateCase.cases.pop();
duplicateCase.cases.push(clone(duplicateCase.cases[0]));
assert.equal(duplicateCase.cases.length, EXPECTED_CASE_IDS.length);
check('D-duplicate-masks-omission-with-forged-PASS', duplicateCase, runner, 1);

check('E-PASS-JSON-but-nonzero-node-exit', original, {
  ...runner, exit_code: 13,
}, 1);

check('F-missing-evidence-file', null, runner, 1);
check('F-corrupted-JSON', '{"status":"PASS",', runner, 1);
check('F-missing-runner-exit-record', original, null, 1);
check('F-stale-run-identity', { ...clone(original),
  execution_identity: { ...original.execution_identity, run_id: 'stale-run' } }, runner, 1);
check('F-non-success-Actions-step', original, runner, 1, 'failure');

const contradictorySummary = clone(original);
contradictorySummary.cases[0].status = 'FAIL';
contradictorySummary.summary = { PASS: EXPECTED_CASE_IDS.length, FAIL: 0, NOT_PROVEN: 0 };
check('G-contradictory-forged-summary', contradictorySummary, runner, 1);

const missingSummary = clone(original);
delete missingSummary.summary;
check('H-missing-summary-with-26-PASS-cases', missingSummary, runner, 1);

const unboundedUpstream = clone(original);
unboundedUpstream.upstream_known_errors = [{
  scenario: 'permission-isolation',
  code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
  message: "Cannot read properties of null (reading 'getAttribute')",
  asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
  asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
  line: 1,
  column: 66285,
  document: '/wu21-frontend-inbox/?view=entry&id=1&lid=1',
}];
check('I-unbounded-upstream-exception-outside-entry-navigation', unboundedUpstream, runner, 1);

// F-01 required falsification controls against authentic CI output:
const missingUpstreamArray = clone(original);
delete missingUpstreamArray.upstream_known_errors;
check('J1-missing-upstream-known-errors-array', missingUpstreamArray, runner, 1);

const missingObservedCount = clone(original);
delete missingObservedCount.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO)
  .observations.observed_upstream_known_error_count;
check('J2-missing-observed-upstream-known-error-count', missingObservedCount, runner, 1);

const mismatchedObservedCount = clone(original);
mismatchedObservedCount.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO)
  .observations.observed_upstream_known_error_count = original.upstream_known_errors.length + 1;
check('J3-observed-upstream-count-mismatch', mismatchedObservedCount, runner, 1);

const mismatchedLimitationOccurrences = clone(original);
if (mismatchedLimitationOccurrences.qualification_limitations.length === 0) {
  mismatchedLimitationOccurrences.qualification_limitations.push({
    code: EXPECTED_LIMITATION_CODE,
    upstream_error_code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
    affected_scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
    occurrences: 99,
    clean_entry_detail_client_js_proven: false,
    upstream_known_error_not_treated_as_navigation_or_authorization_proof: true,
  });
} else {
  mismatchedLimitationOccurrences.qualification_limitations[0].occurrences += 1;
}
check('J4-limitation-occurrence-count-mismatch', mismatchedLimitationOccurrences, runner, 1);

const malformedUpstreamRecord = clone(original);
malformedUpstreamRecord.upstream_known_errors = [{
  scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
  code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
  asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
  line: -1,
  column: '66285',
  document: 'view=entry',
}];
check('J5-malformed-upstream-exception-record', malformedUpstreamRecord, runner, 1);

const duplicateContradictoryRecords = clone(original);
const seedRecord = duplicateContradictoryRecords.upstream_known_errors[0] ?? {
  scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
  occurrence: 1,
  code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
  message: "Cannot read properties of null (reading 'getAttribute')",
  asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
  asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
  line: 1,
  column: 66285,
  document: '/wu21-frontend-inbox/?view=entry&id=1&lid=25',
};
duplicateContradictoryRecords.upstream_known_errors = [
  { ...seedRecord, occurrence: 1 },
  { ...seedRecord, occurrence: 1 },
];
duplicateContradictoryRecords.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO)
  .observations.observed_upstream_known_error_count = 2;
check('J6-duplicate-and-contradictory-upstream-records', duplicateContradictoryRecords, runner, 1);

const validEmptyList = clone(original);
validEmptyList.upstream_known_errors = [];
validEmptyList.qualification_limitations = [];
const emptyNav = validEmptyList.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
emptyNav.observations.entry_detail_client_script_clean = true;
emptyNav.observations.observed_upstream_known_error_count = 0;
emptyNav.observations.claim_boundary = CLEAN_RUNTIME_CLAIM_BOUNDARY;
if (validEmptyList.runtime_health) {
  validEmptyList.runtime_health.upstream_known_error_count = 0;
  validEmptyList.runtime_health.entry_detail_client_script_clean = true;
  validEmptyList.runtime_health.complete_runtime_health_proven = true;
  validEmptyList.runtime_health.qualification_claim_scope = 'APPLICATION_SCENARIOS_AND_CLEAN_CLIENT_RUNTIME';
}
check('J7-valid-explicit-empty-upstream-list', validEmptyList, runner, 0);

if (original.upstream_known_errors.length > 0) {
  const validMultiple = clone(original);
  const first = validMultiple.upstream_known_errors[0];
  validMultiple.upstream_known_errors = [
    { ...first, occurrence: 1 },
    { ...first, occurrence: 2 },
  ];
  const multiNav = validMultiple.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
  multiNav.observations.entry_detail_client_script_clean = false;
  multiNav.observations.observed_upstream_known_error_count = 2;
  multiNav.observations.claim_boundary = BOUNDED_UPSTREAM_CLAIM_BOUNDARY;
  validMultiple.qualification_limitations[0].occurrences = 2;
  if (validMultiple.runtime_health) {
    validMultiple.runtime_health.upstream_known_error_count = 2;
    validMultiple.runtime_health.entry_detail_client_script_clean = false;
    validMultiple.runtime_health.complete_runtime_health_proven = false;
  }
  check('J8-valid-multiple-upstream-occurrences', validMultiple, runner, 0);

  const noHttpWitness = clone(original);
  noHttpWitness.upstream_asset_responses = [];
  check('J9-upstream-error-without-matching-http-response-witness', noHttpWitness, runner, 1);
}

const deletedHttpWitnessField = clone(original);
delete deletedHttpWitnessField.upstream_asset_responses;
check('J10-deleted-upstream-asset-responses-field', deletedHttpWitnessField, runner, 1);

// F-18/R-4 falsification controls: full-URL query tampering and foreign-origin attribution.
const mismatchedFullUrlQuery = clone(original);
if (mismatchedFullUrlQuery.upstream_known_errors.length > 0 && mismatchedFullUrlQuery.upstream_asset_responses.length > 0) {
  const targetUrl = mismatchedFullUrlQuery.upstream_known_errors[0].script_url;
  for (const obs of mismatchedFullUrlQuery.upstream_asset_responses) {
    if (obs.url === targetUrl) obs.url = `${obs.url}&tampered=1`;
  }
} else {
  mismatchedFullUrlQuery.upstream_asset_responses.push({
    url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5&tampered=1',
    pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    asset_version: 'mismatch',
    status: 200,
    byte_length: 100,
    sha256: 'a'.repeat(64),
  });
}
check('J11-mismatched-full-url-query-http-witness', mismatchedFullUrlQuery, runner, 1);

const foreignOriginAttribution = clone(original);
const foreignOrigin = 'http://127.0.0.1:9090';
if (foreignOriginAttribution.upstream_known_errors.length > 0 && foreignOriginAttribution.upstream_asset_responses.length > 0) {
  const origUrl = foreignOriginAttribution.upstream_known_errors[0].script_url;
  const parsed = new URL(origUrl);
  const foreignUrl = `${foreignOrigin}${parsed.pathname}${parsed.search}`;
  foreignOriginAttribution.upstream_known_errors[0].script_url = foreignUrl;
  for (const obs of foreignOriginAttribution.upstream_asset_responses) {
    if (obs.url === origUrl) obs.url = foreignUrl;
  }
} else {
  const sha = 'a'.repeat(64);
  const foreignUrl = `${foreignOrigin}/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`;
  foreignOriginAttribution.upstream_known_errors = [{
    scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
    occurrence: 1,
    code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
    message: "Cannot read properties of null (reading 'getAttribute')",
    asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    script_url: foreignUrl,
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    local_asset_sha256: sha,
    browser_response_sha256: sha,
    line: 1,
    column: 66285,
    document: '/wu21-frontend-inbox/?view=entry&id=1&lid=25',
  }];
  foreignOriginAttribution.upstream_asset_responses = [{
    url: foreignUrl,
    pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    status: 200,
    byte_length: 100,
    sha256: sha,
  }];
  foreignOriginAttribution.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO)
    .observations.observed_upstream_known_error_count = 1;
}
check('J12-foreign-origin-script-url-and-http-witness', foreignOriginAttribution, runner, 1);

// Coordinated full-artifact origin forgery against external authoritative WU21_BASE_URL.
const coordinatedOriginForgery = clone(original);
const rewriteToForeign = raw => {
  const u = new URL(raw);
  return `http://127.0.0.1:9090${u.pathname}${u.search}`;
};
const forgedNav = coordinatedOriginForgery.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
forgedNav.observations.destination = rewriteToForeign(forgedNav.observations.destination);
for (const rec of coordinatedOriginForgery.upstream_known_errors) {
  rec.script_url = rewriteToForeign(rec.script_url);
}
for (const obs of coordinatedOriginForgery.upstream_asset_responses) {
  obs.url = rewriteToForeign(obs.url);
}
check('J13-coordinated-foreign-origin-full-artifact-forgery', coordinatedOriginForgery, runner, 1);

fs.writeFileSync(path.join(out, 'blocksy-completeness-falsification-results.json'),
  JSON.stringify({ status: 'PASS', controls: records, base_cases: original.cases.length }, null, 2) + '\n');
console.log('BLOCKSY_COMPLETENESS_FALSIFICATION_PASS controls=' + records.length);
