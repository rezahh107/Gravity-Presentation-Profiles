import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The single authoritative inventory for the original 26 authentic Blocksy
// qualification cases. Both the browser finalizer and the Actions gate use it.
const routes = ['shortcode', 'block'];
const viewports = [1440, 414, 390, 360, 320];
export const EXPECTED_CASE_IDS = Object.freeze([
  ...routes.map(route => 'title-before-' + route),
  'title-native-page-setting-source',
  ...routes.map(route => 'title-after-' + route),
  ...routes.flatMap(route => viewports.map(width => 'geometry-' + route + '-' + width)),
  'unrelated-negative-control',
  ...routes.flatMap(route => [
    'search-' + route, 'sort-pager-' + route, 'manual-refresh-' + route,
  ]),
  'live-refresh-shortcode',
  'authorized-entry-navigation',
  'permission-isolation',
  'keyboard-action-accessibility',
]);
if (EXPECTED_CASE_IDS.length !== 26 || new Set(EXPECTED_CASE_IDS).size !== 26) {
  throw new Error('BLOCKSY_INVENTORY_INVALID: expected 26 distinct cases');
}

export const ALLOWED_UPSTREAM_EXCEPTION_SCENARIO = 'authorized-entry-navigation';
export const ALLOWED_UPSTREAM_EXCEPTION_CODE = 'UPSTREAM_GF_KNOWN_ERROR_OBSERVED';

export function executionIdentity(env = process.env) {
  return {
    head_sha: env.GPP_BLOCKSY_HEAD_SHA ?? null,
    run_id: env.GITHUB_RUN_ID ?? null,
    run_attempt: env.GITHUB_RUN_ATTEMPT ?? null,
  };
}

const nonempty = value => typeof value === 'string' && value.length > 0;
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonNegativeInt = value => Number.isInteger(value) && value >= 0;

function identityMatches(value, expected) {
  return value && typeof value === 'object' && Object.keys(expected).every(key =>
    nonempty(expected[key]) && value[key] === expected[key]);
}

export function inspectSummaryConsistency(evidence) {
  if (!isPlainObject(evidence)) {
    return { valid: false, contradictory: false, allPass: false, problems: ['Evidence is missing or malformed'] };
  }
  const summary = evidence.summary;
  const summaryKeys = ['PASS', 'FAIL', 'NOT_PROVEN'];
  if (!isPlainObject(summary) ||
      Object.keys(summary).length !== summaryKeys.length ||
      !summaryKeys.every(key => Object.hasOwn(summary, key) && isNonNegativeInt(summary[key]))) {
    return { valid: false, contradictory: false, allPass: false, problems: ['Summary is missing or malformed'] };
  }

  const cases = Array.isArray(evidence.cases) ? evidence.cases : [];
  const actual = { PASS: 0, FAIL: 0, NOT_PROVEN: 0, invalid: 0 };
  for (const record of cases) {
    if (isPlainObject(record) && (record.status === 'PASS' || record.status === 'FAIL' || record.status === 'NOT_PROVEN')) {
      actual[record.status] += 1;
    } else {
      actual.invalid += 1;
    }
  }

  const problems = [];
  let contradictory = false;
  const countsMatchCases =
    actual.invalid === 0 &&
    summary.PASS === actual.PASS &&
    summary.FAIL === actual.FAIL &&
    summary.NOT_PROVEN === actual.NOT_PROVEN &&
    (summary.PASS + summary.FAIL + summary.NOT_PROVEN) === cases.length;

  if (!countsMatchCases) {
    contradictory = true;
  }

  const hasErrors =
    (Array.isArray(evidence.errors) && evidence.errors.length > 0) ||
    (Array.isArray(evidence.page_errors) && evidence.page_errors.length > 0);
  const allExpectedCasesPass =
    cases.length === EXPECTED_CASE_IDS.length &&
    summary.PASS === EXPECTED_CASE_IDS.length &&
    summary.FAIL === 0 &&
    summary.NOT_PROVEN === 0;

  if (evidence.status === 'PASS' && (!allExpectedCasesPass || hasErrors || evidence.run_finished !== true)) {
    contradictory = true;
  }
  if (evidence.status === 'FAIL' && evidence.run_finished === true && allExpectedCasesPass && !hasErrors) {
    contradictory = true;
  }

  if (contradictory) {
    problems.push('Contradictory summary');
  } else if (!allExpectedCasesPass) {
    problems.push('Summary reflects non-PASS scenarios');
  }

  return {
    valid: problems.length === 0,
    contradictory,
    allPass: !contradictory && allExpectedCasesPass,
    problems,
  };
}

export function inspectUpstreamExceptionBounds(evidence) {
  if (!isPlainObject(evidence) || evidence.upstream_known_errors === undefined) {
    return { valid: true, problems: [] };
  }
  if (!Array.isArray(evidence.upstream_known_errors)) {
    return { valid: false, problems: ['Malformed upstream_known_errors record'] };
  }
  const problems = [];
  for (const item of evidence.upstream_known_errors) {
    if (!isPlainObject(item) ||
        item.code !== ALLOWED_UPSTREAM_EXCEPTION_CODE ||
        item.scenario !== ALLOWED_UPSTREAM_EXCEPTION_SCENARIO ||
        item.asset !== '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js' ||
        typeof item.document !== 'string' ||
        !item.document.includes('view=entry')) {
      problems.push('Unbounded upstream known-error exception');
      break;
    }
  }
  if (evidence.upstream_known_errors.length > 0) {
    const limitations = Array.isArray(evidence.qualification_limitations)
      ? evidence.qualification_limitations
      : [];
    const matchingLimitation = limitations.some(item =>
      isPlainObject(item) &&
      item.affected_scenario === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO &&
      item.upstream_error_code === ALLOWED_UPSTREAM_EXCEPTION_CODE &&
      item.clean_entry_detail_client_js_proven === false &&
      item.upstream_known_error_not_treated_as_navigation_or_authorization_proof === true
    );
    if (!matchingLimitation) {
      problems.push('Missing explicit limitation record for isolated upstream known error');
    }
    const cases = Array.isArray(evidence.cases) ? evidence.cases : [];
    const navCase = cases.find(item => isPlainObject(item) && item.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
    if (navCase && navCase.observations?.entry_detail_client_script_clean !== false) {
      problems.push('Upstream known error disguised as clean Entry Detail client-script execution');
    }
    if (evidence.pageerror_negative_control?.status !== 'PASS') {
      problems.push('Missing passing pageerror negative control for isolated upstream known error');
    }
  }
  return { valid: problems.length === 0, problems };
}

export function inspectCaseCompletion(evidence) {
  const problems = [];
  if (!isPlainObject(evidence)) {
    return { complete: false, problems: ['Evidence is missing or malformed'] };
  }
  if (evidence.run_finished !== true) problems.push('Browser execution did not reach the final scenario boundary');
  if (!Array.isArray(evidence.cases)) problems.push('Scenario records are missing');
  const cases = Array.isArray(evidence.cases) ? evidence.cases : [];
  const counts = new Map();
  for (const record of cases) {
    if (!record || typeof record.id !== 'string') {
      problems.push('Malformed scenario record');
      continue;
    }
    counts.set(record.id, (counts.get(record.id) ?? 0) + 1);
    if (record.status !== 'PASS') problems.push('Non-PASS scenario: ' + record.id + '=' + record.status);
  }
  for (const id of EXPECTED_CASE_IDS) {
    if ((counts.get(id) ?? 0) !== 1) {
      problems.push('Expected exactly one execution: ' + id + ', observed=' + (counts.get(id) ?? 0));
    }
  }
  for (const id of counts.keys()) {
    if (!EXPECTED_CASE_IDS.includes(id)) problems.push('Unexpected scenario: ' + id);
  }
  if (cases.length !== EXPECTED_CASE_IDS.length) {
    problems.push('Scenario count mismatch: ' + cases.length + '/' + EXPECTED_CASE_IDS.length);
  }
  if (!Array.isArray(evidence.errors) || evidence.errors.length !== 0) problems.push('Unexpected execution/assertion errors');
  if (!Array.isArray(evidence.page_errors) || evidence.page_errors.length !== 0) problems.push('Uncaught browser exceptions');

  const summaryCheck = inspectSummaryConsistency(evidence);
  problems.push(...summaryCheck.problems);

  const upstreamCheck = inspectUpstreamExceptionBounds(evidence);
  problems.push(...upstreamCheck.problems);

  return { complete: problems.length === 0, problems };
}

export function inspectQualificationGate(evidence, runner, options = {}) {
  const failures = [];
  const cases = inspectCaseCompletion(evidence);
  failures.push(...cases.problems);
  const expected = options.identity ?? executionIdentity();
  if (!identityMatches(evidence?.execution_identity, expected)) failures.push('Missing/stale/mismatched evidence execution identity');
  if (!identityMatches(runner?.execution_identity, expected)) failures.push('Missing/stale/mismatched runner execution identity');
  if (evidence?.status !== 'PASS') failures.push('Evidence status is not PASS');
  const summaryCheck = inspectSummaryConsistency(evidence);
  if (!summaryCheck.allPass) {
    failures.push('Final PASS/FAIL/NOT_PROVEN summary is missing, non-PASS, or contradictory');
  }
  if (!runner || !Number.isInteger(runner.exit_code) || runner.exit_code !== 0) {
    failures.push('Actual Node runner exit was missing or nonzero');
  }
  if (!runner || !Number.isInteger(runner.log_exit_code) || runner.log_exit_code !== 0) {
    failures.push('Node runner log capture exited abnormally or is missing');
  }
  if (options.stepOutcome !== 'success') failures.push('GitHub Actions Node execution step was not successful');
  return { pass: failures.length === 0, failures, expected_count: EXPECTED_CASE_IDS.length,
    observed_count: Array.isArray(evidence?.cases) ? evidence.cases.length : null };
}

// Exactly the same gate is used in production CI and in falsification controls.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, evidenceFile, exitFile] = process.argv.slice(2);
  if (command !== '--gate' || !evidenceFile || !exitFile) {
    console.error('Usage: node blocksy-qualification-completeness.mjs --gate EVIDENCE_JSON RUNNER_JSON');
    process.exitCode = 1;
  } else {
    try {
      const evidence = JSON.parse(fs.readFileSync(evidenceFile, 'utf8'));
      const runner = JSON.parse(fs.readFileSync(exitFile, 'utf8'));
      const verdict = inspectQualificationGate(evidence, runner, {
        stepOutcome: process.env.GPP_BLOCKSY_STEP_OUTCOME,
      });
      console.log('BLOCKSY_EXTENDED_QUALIFICATION_GATE ' + JSON.stringify(verdict));
      if (!verdict.pass) process.exitCode = 1;
    } catch (error) {
      console.error('BLOCKSY_EXTENDED_QUALIFICATION_GATE FAIL_CLOSED ' + String(error?.message || error));
      process.exitCode = 1;
    }
  }
}
