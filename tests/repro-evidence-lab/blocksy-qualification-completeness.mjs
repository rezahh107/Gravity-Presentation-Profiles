import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UPSTREAM_GF_KNOWN_ERROR,
  extractCanonicalHttpOrigin,
  hasUnambiguousUpstreamHttpResponseWitness,
  isValidUpstreamGfErrorRecord,
  isValidUpstreamHttpObservation,
  parseCanonicalOrigin,
} from './upstream-gf-known-error.mjs';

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
export const ALLOWED_UPSTREAM_EXCEPTION_CODE = UPSTREAM_GF_KNOWN_ERROR;
export const EXPECTED_LIMITATION_CODE = 'UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_DEFECT_ISOLATED';
export const BOUNDED_UPSTREAM_CLAIM_BOUNDARY =
  'BOUNDED_URL_AND_PROTECTED_DOM_WITNESS_ONLY_UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_ERROR_PRESENT';
export const CLEAN_RUNTIME_CLAIM_BOUNDARY = 'CLEAN_NAVIGATION_AND_CLIENT_RUNTIME';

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

function documentMatchesNavigationObservations(documentValue, observations) {
  if (!isPlainObject(observations)) return false;
  let parsedDoc;
  try {
    parsedDoc = new URL(documentValue, 'http://127.0.0.1:8080');
  } catch {
    return false;
  }
  const docFormId = parsedDoc.searchParams.get('id');
  const docEntryId = parsedDoc.searchParams.get('lid');
  if (typeof observations.destination === 'string' && observations.destination.length > 0) {
    try {
      const dest = new URL(observations.destination);
      if (parsedDoc.pathname !== dest.pathname ||
          docFormId !== dest.searchParams.get('id') ||
          docEntryId !== dest.searchParams.get('lid')) {
        return false;
      }
    } catch {
      return false;
    }
  }
  if (isPlainObject(observations.witness)) {
    if (observations.witness.form_id !== undefined && String(observations.witness.form_id) !== docFormId) {
      return false;
    }
    if (observations.witness.entry_id !== undefined && String(observations.witness.entry_id) !== docEntryId) {
      return false;
    }
  }
  return true;
}

export function inspectUpstreamExceptionBounds(evidence, options = {}) {
  if (!isPlainObject(evidence)) {
    return { valid: false, problems: ['Evidence is missing or malformed'] };
  }
  const problems = [];
  let externalOrigin = null;
  if (options.expectedOrigin !== undefined) {
    externalOrigin = parseCanonicalOrigin(options.expectedOrigin);
    if (!externalOrigin) {
      problems.push('Invalid authoritative expectedOrigin option for Blocksy qualification');
      return { valid: false, problems };
    }
  } else if (process.env.WU21_BASE_URL !== undefined) {
    externalOrigin = extractCanonicalHttpOrigin(process.env.WU21_BASE_URL);
    if (!externalOrigin) {
      problems.push('Missing or malformed WU21_BASE_URL authoritative host origin');
      return { valid: false, problems };
    }
  }
  if (!Object.hasOwn(evidence, 'upstream_known_errors') || !Array.isArray(evidence.upstream_known_errors)) {
    problems.push('Missing or malformed upstream_known_errors evidence array');
    return { valid: false, problems };
  }
  if (!Object.hasOwn(evidence, 'qualification_limitations') || !Array.isArray(evidence.qualification_limitations)) {
    problems.push('Missing or malformed qualification_limitations evidence array');
    return { valid: false, problems };
  }
  if (!Object.hasOwn(evidence, 'upstream_asset_responses') || !Array.isArray(evidence.upstream_asset_responses)) {
    problems.push('Missing or malformed upstream_asset_responses evidence array');
    return { valid: false, problems };
  }
  const allResponsesValid = evidence.upstream_asset_responses.every(obs => isValidUpstreamHttpObservation(obs));
  if (!allResponsesValid) {
    problems.push('Malformed or URL-inconsistent entry in upstream_asset_responses');
  } else if (externalOrigin !== null &&
             !evidence.upstream_asset_responses.every(obs => new URL(obs.url).origin === externalOrigin)) {
    problems.push('upstream_asset_responses contains HTTP observation from foreign origin');
  }

  const upstreamErrors = evidence.upstream_known_errors;
  const limitations = evidence.qualification_limitations;
  const cases = Array.isArray(evidence.cases) ? evidence.cases : [];
  const navCase = cases.find(item => isPlainObject(item) && item.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
  const navObs = isPlainObject(navCase?.observations) ? navCase.observations : null;
  const destOrigin = extractCanonicalHttpOrigin(navObs?.destination);
  if (externalOrigin !== null && (!destOrigin || destOrigin !== externalOrigin)) {
    problems.push('authorized-entry-navigation destination origin contradicts authoritative WU21_BASE_URL host origin');
  }
  const expectedOrigin = externalOrigin ?? destOrigin;

  if (!navCase || !navObs) {
    problems.push('Missing authorized-entry-navigation observations for upstream exception contract');
  } else if (!Object.hasOwn(navObs, 'observed_upstream_known_error_count') ||
             !isNonNegativeInt(navObs.observed_upstream_known_error_count)) {
    problems.push('Missing or non-integer observed_upstream_known_error_count in authorized-entry-navigation');
  } else if (navObs.observed_upstream_known_error_count !== upstreamErrors.length) {
    problems.push(
      `Upstream known error count mismatch: upstream_known_errors=${upstreamErrors.length}, observed_upstream_known_error_count=${navObs.observed_upstream_known_error_count}`
    );
  }

  let referenceScriptUrl;
  let referenceAssetVersion;
  let referenceLocalHash;
  let referenceBrowserHash;
  const withOccurrence = [];
  const unsequencedFingerprints = new Set();

  for (let index = 0; index < upstreamErrors.length; index++) {
    const item = upstreamErrors[index];
    if (!expectedOrigin) {
      problems.push('Missing or non-HTTP authorized-entry-navigation destination origin for upstream script_url attribution');
      break;
    }
    if (!isValidUpstreamGfErrorRecord(item, {
      allowedScenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
      requireScenario: true,
      requireContentHashes: true,
      expectedOrigin,
    })) {
      problems.push('Malformed or unbounded upstream known-error exception record');
      break;
    }
    if (!hasUnambiguousUpstreamHttpResponseWitness(item, evidence.upstream_asset_responses, { expectedOrigin })) {
      problems.push('Upstream known-error record lacks unambiguous matching full-URL HTTP response SHA-256 witness in upstream_asset_responses');
      break;
    }
    if (navObs && !documentMatchesNavigationObservations(item.document, navObs)) {
      problems.push('Upstream known-error document contradicts authorized-entry-navigation destination or witness');
      break;
    }
    if (index === 0) {
      referenceScriptUrl = item.script_url;
      referenceAssetVersion = item.asset_version;
      referenceLocalHash = item.local_asset_sha256;
      referenceBrowserHash = item.browser_response_sha256;
    } else {
      if (item.script_url !== referenceScriptUrl ||
          item.asset_version !== referenceAssetVersion ||
          (referenceLocalHash !== undefined && item.local_asset_sha256 !== undefined && item.local_asset_sha256 !== referenceLocalHash) ||
          (referenceBrowserHash !== undefined && item.browser_response_sha256 !== undefined && item.browser_response_sha256 !== referenceBrowserHash)) {
        problems.push('Contradictory asset identity across upstream known-error records');
        break;
      }
    }
    if (Object.hasOwn(item, 'occurrence')) {
      withOccurrence.push(item.occurrence);
    } else {
      const fingerprint = `${item.document}|${item.line}|${item.column}|${item.asset_version ?? ''}`;
      if (unsequencedFingerprints.has(fingerprint)) {
        problems.push('Duplicate unsequenced upstream known-error record');
        break;
      }
      unsequencedFingerprints.add(fingerprint);
    }
  }

  if (withOccurrence.length > 0) {
    if (withOccurrence.length !== upstreamErrors.length) {
      problems.push('Inconsistent occurrence numbering across upstream known-error records');
    } else {
      for (let i = 0; i < withOccurrence.length; i++) {
        if (withOccurrence[i] !== i + 1) {
          problems.push('Duplicate or non-sequential occurrence index in upstream known-error records');
          break;
        }
      }
    }
  }

  if (upstreamErrors.length === 0) {
    if (limitations.length !== 0) {
      problems.push('Contradictory qualification_limitations present when upstream_known_errors is empty');
    }
    if (navObs) {
      if (navObs.entry_detail_client_script_clean !== true) {
        problems.push('Empty upstream_known_errors contradicts entry_detail_client_script_clean!==true');
      }
      if (Object.hasOwn(navObs, 'claim_boundary') && navObs.claim_boundary !== CLEAN_RUNTIME_CLAIM_BOUNDARY) {
        problems.push('Empty upstream_known_errors contradicts non-clean claim_boundary');
      }
    }
  } else {
    if (limitations.length !== 1) {
      problems.push(
        limitations.length === 0
          ? 'Missing explicit limitation record for isolated upstream known error'
          : 'Duplicate or contradictory qualification_limitations records'
      );
    } else {
      const lim = limitations[0];
      const validLimitation =
        isPlainObject(lim) &&
        lim.code === EXPECTED_LIMITATION_CODE &&
        lim.affected_scenario === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO &&
        lim.upstream_error_code === ALLOWED_UPSTREAM_EXCEPTION_CODE &&
        Number.isInteger(lim.occurrences) &&
        lim.occurrences === upstreamErrors.length &&
        lim.clean_entry_detail_client_js_proven === false &&
        lim.upstream_known_error_not_treated_as_navigation_or_authorization_proof === true &&
        (!Object.hasOwn(lim, 'navigation_and_authorization_claim_scope') || nonempty(lim.navigation_and_authorization_claim_scope));
      if (!validLimitation) {
        problems.push('Malformed or contradictory qualification_limitations record (including occurrences mismatch)');
      }
    }

    if (navObs) {
      if (navObs.entry_detail_client_script_clean !== false) {
        problems.push('Upstream known error disguised as clean Entry Detail client-script execution');
      }
      if (navObs.claim_boundary !== BOUNDED_UPSTREAM_CLAIM_BOUNDARY) {
        problems.push('Missing or contradictory bounded claim_boundary for upstream known error');
      }
    }

    if (evidence.pageerror_negative_control?.status !== 'PASS') {
      problems.push('Missing passing pageerror negative control for isolated upstream known error');
    }
  }

  if (Object.hasOwn(evidence, 'runtime_health')) {
    const rh = evidence.runtime_health;
    const pageErrorCount = Array.isArray(evidence.page_errors) ? evidence.page_errors.length : null;
    const expectedClean = pageErrorCount === 0 && upstreamErrors.length === 0;
    if (!isPlainObject(rh) ||
        rh.upstream_known_error_count !== upstreamErrors.length ||
        rh.unclassified_page_error_count !== pageErrorCount ||
        rh.entry_detail_client_script_clean !== expectedClean ||
        rh.complete_runtime_health_proven !== (expectedClean && Array.isArray(evidence.errors) && evidence.errors.length === 0)) {
      problems.push('Contradictory runtime_health summary in qualification artifact');
    }
  }

  return { valid: problems.length === 0, problems };
}

export function inspectCaseCompletion(evidence, options = {}) {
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

  const upstreamCheck = inspectUpstreamExceptionBounds(evidence, options);
  problems.push(...upstreamCheck.problems);

  return { complete: problems.length === 0, problems };
}

export function inspectQualificationGate(evidence, runner, options = {}) {
  const failures = [];
  const cases = inspectCaseCompletion(evidence, options);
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
  const pass = failures.length === 0;
  const upstreamCount = Array.isArray(evidence?.upstream_known_errors)
    ? evidence.upstream_known_errors.length
    : null;
  const clientClean = pass && upstreamCount === 0;
  return {
    pass,
    failures,
    expected_count: EXPECTED_CASE_IDS.length,
    observed_count: Array.isArray(evidence?.cases) ? evidence.cases.length : null,
    upstream_known_error_count: upstreamCount,
    entry_detail_client_script_clean: clientClean,
    complete_runtime_health_proven: clientClean,
    qualification_claim_scope: !pass
      ? 'QUALIFICATION_FAILED'
      : clientClean
        ? 'APPLICATION_SCENARIOS_AND_CLEAN_CLIENT_RUNTIME'
        : 'APPLICATION_SCENARIOS_PASSED_WITH_ISOLATED_UPSTREAM_GF_ENTRY_DETAIL_LIMITATION',
  };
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
      const gateOrigin = extractCanonicalHttpOrigin(process.env.WU21_BASE_URL);
      if (!gateOrigin) {
        throw new Error('Missing or invalid authoritative WU21_BASE_URL for Blocksy qualification gate');
      }
      const verdict = inspectQualificationGate(evidence, runner, {
        stepOutcome: process.env.GPP_BLOCKSY_STEP_OUTCOME,
        expectedOrigin: gateOrigin,
      });
      console.log('BLOCKSY_EXTENDED_QUALIFICATION_GATE ' + JSON.stringify(verdict));
      if (!verdict.pass) process.exitCode = 1;
    } catch (error) {
      console.error('BLOCKSY_EXTENDED_QUALIFICATION_GATE FAIL_CLOSED ' + String(error?.message || error));
      process.exitCode = 1;
    }
  }
}
