import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_UPSTREAM_EXCEPTION_CODE,
  ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
  BOUNDED_UPSTREAM_CLAIM_BOUNDARY,
  CLEAN_RUNTIME_CLAIM_BOUNDARY,
  EXPECTED_CASE_IDS,
  EXPECTED_LIMITATION_CODE,
  inspectCaseCompletion,
  inspectQualificationGate,
  inspectSummaryConsistency,
  inspectUpstreamExceptionBounds,
} from './blocksy-qualification-completeness.mjs';

const identity = { head_sha: 'eae9d9eaefede5b0dc8df9a778a9a4339c904254', run_id: '101', run_attempt: '1' };
const cleanRunner = { execution_identity: identity, exit_code: 0, log_exit_code: 0 };
const sampleSha = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08';

function makeCleanEvidence() {
  return {
    status: 'PASS',
    run_finished: true,
    execution_identity: { ...identity },
    cases: EXPECTED_CASE_IDS.map(id => ({
      id,
      status: 'PASS',
      observations: id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO
        ? {
            destination: 'http://127.0.0.1:8080/wu21-frontend-inbox/?page=gravityflow-inbox&view=entry&id=1&lid=25',
            witness: { entry_id: 25, form_id: 1, national_id: 'SYN-A-000024' },
            entry_detail_client_script_clean: true,
            observed_upstream_known_error_count: 0,
            claim_boundary: CLEAN_RUNTIME_CLAIM_BOUNDARY,
          }
        : {},
    })),
    errors: [],
    page_errors: [],
    upstream_known_errors: [],
    upstream_asset_responses: [],
    qualification_limitations: [],
    runtime_health: {
      application_scenarios_passed: true,
      unclassified_page_error_count: 0,
      upstream_known_error_count: 0,
      entry_detail_client_script_clean: true,
      complete_runtime_health_proven: true,
      qualification_claim_scope: 'APPLICATION_SCENARIOS_AND_CLEAN_CLIENT_RUNTIME',
    },
    pageerror_negative_control: { status: 'PASS', rejected: 2 },
    summary: { PASS: EXPECTED_CASE_IDS.length, FAIL: 0, NOT_PROVEN: 0 },
  };
}

function makeBoundedUpstreamEvidence({ occurrences = 1, includeHashes = true, includeOccurrenceField = true, includeAssetResponses = true } = {}) {
  const ev = makeCleanEvidence();
  const nav = ev.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
  nav.observations = {
    destination: 'http://127.0.0.1:8080/wu21-frontend-inbox/?page=gravityflow-inbox&view=entry&id=1&lid=25',
    native_click: true,
    witness: { entry_id: 25, form_id: 1, national_id: 'SYN-A-000024' },
    operator_protected_data_visible: true,
    entry_detail_client_script_clean: false,
    observed_upstream_known_error_count: occurrences,
    claim_boundary: BOUNDED_UPSTREAM_CLAIM_BOUNDARY,
  };
  ev.upstream_asset_responses = includeAssetResponses ? [{
    url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5',
    pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    status: 200,
    byte_length: 104006,
    sha256: sampleSha,
  }] : [];
  ev.upstream_known_errors = Array.from({ length: occurrences }, (_, index) => ({
    scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
    ...(includeOccurrenceField ? { occurrence: index + 1 } : {}),
    code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
    message: "Cannot read properties of null (reading 'getAttribute')",
    asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    script_url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5',
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    ...(includeHashes ? {
      local_asset_sha256: sampleSha,
      browser_response_sha256: sampleSha,
    } : {}),
    line: 1,
    column: 66285,
    document: '/wu21-frontend-inbox/?view=entry&id=1&lid=25',
  }));
  ev.qualification_limitations = [{
    code: EXPECTED_LIMITATION_CODE,
    upstream_error_code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
    affected_scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
    occurrences,
    clean_entry_detail_client_js_proven: false,
    upstream_known_error_not_treated_as_navigation_or_authorization_proof: true,
    navigation_and_authorization_claim_scope: 'Bounded native URL and protected DOM witness only.',
  }];
  ev.runtime_health = {
    application_scenarios_passed: true,
    unclassified_page_error_count: 0,
    upstream_known_error_count: occurrences,
    entry_detail_client_script_clean: false,
    complete_runtime_health_proven: false,
    qualification_claim_scope: 'APPLICATION_SCENARIOS_PASSED_WITH_ISOLATED_UPSTREAM_GF_ENTRY_DETAIL_LIMITATION',
  };
  ev.pageerror_negative_control = {
    status: 'PASS',
    rejected: ["Cannot read properties of null (reading 'getAttribute')", 'GPP_UNRELATED_PAGE_ERROR_CONTROL'],
  };
  return ev;
}

test('accepts valid empty upstream_known_errors list with clean runtime health', () => {
  const ev = makeCleanEvidence();
  assert.equal(inspectUpstreamExceptionBounds(ev).valid, true);
  assert.equal(inspectCaseCompletion(ev).complete, true);
  const verdict = inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' });
  assert.equal(verdict.pass, true);
  assert.equal(verdict.upstream_known_error_count, 0);
  assert.equal(verdict.entry_detail_client_script_clean, true);
  assert.equal(verdict.complete_runtime_health_proven, true);
  assert.equal(verdict.qualification_claim_scope, 'APPLICATION_SCENARIOS_AND_CLEAN_CLIENT_RUNTIME');
});

test('accepts valid complete bounded upstream evidence and rejects hashless or HTTP-witness-less records unconditionally', () => {
  const current = makeBoundedUpstreamEvidence({ occurrences: 1, includeHashes: true, includeOccurrenceField: true, includeAssetResponses: true });
  const verdict = inspectQualificationGate(current, cleanRunner, { identity, stepOutcome: 'success' });
  assert.equal(verdict.pass, true);
  assert.equal(verdict.upstream_known_error_count, 1);
  assert.equal(verdict.entry_detail_client_script_clean, false);
  assert.equal(verdict.complete_runtime_health_proven, false);
  assert.equal(
    verdict.qualification_claim_scope,
    'APPLICATION_SCENARIOS_PASSED_WITH_ISOLATED_UPSTREAM_GF_ENTRY_DETAIL_LIMITATION'
  );

  // Hashless record with deleted upstream_asset_responses must be rejected unconditionally.
  const missingBoth = makeBoundedUpstreamEvidence({ occurrences: 1, includeHashes: false, includeOccurrenceField: false, includeAssetResponses: false });
  delete missingBoth.upstream_asset_responses;
  assert.equal(inspectUpstreamExceptionBounds(missingBoth).valid, false);
  assert.equal(inspectCaseCompletion(missingBoth).complete, false);
  assert.equal(inspectQualificationGate(missingBoth, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);

  // Even a clean empty-error artifact missing upstream_asset_responses must be rejected unconditionally.
  const cleanMissingResponses = makeCleanEvidence();
  delete cleanMissingResponses.upstream_asset_responses;
  assert.equal(inspectUpstreamExceptionBounds(cleanMissingResponses).valid, false);
  assert.equal(inspectQualificationGate(cleanMissingResponses, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
});

test('accepts legitimate multiple occurrences when sequentially numbered and matched across counts and limitations', () => {
  const multi = makeBoundedUpstreamEvidence({ occurrences: 3 });
  assert.equal(inspectUpstreamExceptionBounds(multi).valid, true);
  assert.equal(inspectCaseCompletion(multi).complete, true);
  const verdict = inspectQualificationGate(multi, cleanRunner, { identity, stepOutcome: 'success' });
  assert.equal(verdict.pass, true);
  assert.equal(verdict.upstream_known_error_count, 3);
  assert.equal(verdict.entry_detail_client_script_clean, false);
});

test('falsification 1: rejects missing or non-array upstream_known_errors, qualification_limitations, or upstream_asset_responses', () => {
  for (const mutate of [
    ev => { delete ev.upstream_known_errors; },
    ev => { ev.upstream_known_errors = undefined; },
    ev => { ev.upstream_known_errors = null; },
    ev => { ev.upstream_known_errors = {}; },
    ev => { delete ev.qualification_limitations; },
    ev => { ev.qualification_limitations = null; },
    ev => { delete ev.upstream_asset_responses; },
    ev => { ev.upstream_asset_responses = null; },
    ev => { ev.upstream_asset_responses = {}; },
  ]) {
    const ev = makeBoundedUpstreamEvidence();
    mutate(ev);
    assert.equal(inspectUpstreamExceptionBounds(ev).valid, false);
    assert.equal(inspectCaseCompletion(ev).complete, false);
    assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
  }
});

test('falsification 2 & 3: rejects missing observed_upstream_known_error_count and count mismatches', () => {
  for (const badCount of [undefined, null, '1', -1, 0, 2, 99]) {
    const ev = makeBoundedUpstreamEvidence({ occurrences: 1 });
    const nav = ev.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
    if (badCount === undefined) {
      delete nav.observations.observed_upstream_known_error_count;
    } else {
      nav.observations.observed_upstream_known_error_count = badCount;
    }
    assert.equal(inspectUpstreamExceptionBounds(ev).valid, false);
    assert.equal(inspectCaseCompletion(ev).complete, false);
    assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
  }
});

test('falsification 4: rejects qualification_limitations[].occurrences mismatch or malformed limitation', () => {
  for (const mutate of [
    ev => { delete ev.qualification_limitations[0].occurrences; },
    ev => { ev.qualification_limitations[0].occurrences = 0; },
    ev => { ev.qualification_limitations[0].occurrences = 2; },
    ev => { ev.qualification_limitations[0].occurrences = '1'; },
    ev => { ev.qualification_limitations[0].code = 'WRONG_CODE'; },
  ]) {
    const ev = makeBoundedUpstreamEvidence({ occurrences: 1 });
    mutate(ev);
    assert.equal(inspectUpstreamExceptionBounds(ev).valid, false);
    assert.equal(inspectCaseCompletion(ev).complete, false);
    assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
  }
});

test('falsification 5: rejects malformed exception records', () => {
  for (const mutate of [
    r => { delete r.message; },
    r => { r.message = 'Different error'; },
    r => { delete r.asset_version; },
    r => { r.asset_version = ''; },
    r => { r.line = 0; },
    r => { r.column = '66285'; },
    r => { r.document = 'view=entry'; },
    r => { r.document = '/wu21-frontend-inbox/?view=entry&id=999&lid=25'; },
    r => { r.browser_response_sha256 = '0'.repeat(64); },
    r => { r.unexpected_field = 'injected'; },
  ]) {
    const ev = makeBoundedUpstreamEvidence({ occurrences: 1 });
    mutate(ev.upstream_known_errors[0]);
    assert.equal(inspectUpstreamExceptionBounds(ev).valid, false);
    assert.equal(inspectCaseCompletion(ev).complete, false);
    assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
  }
});

test('falsification 6: rejects duplicate unsequenced records, duplicate occurrence IDs, contradictory asset versions, and contradictory empty-list states', () => {
  // Unsequenced copy-paste duplicate
  const dupUnsequenced = makeBoundedUpstreamEvidence({ occurrences: 1, includeOccurrenceField: false });
  dupUnsequenced.upstream_known_errors.push({ ...dupUnsequenced.upstream_known_errors[0] });
  dupUnsequenced.qualification_limitations[0].occurrences = 2;
  dupUnsequenced.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO).observations.observed_upstream_known_error_count = 2;
  dupUnsequenced.runtime_health.upstream_known_error_count = 2;
  assert.equal(inspectUpstreamExceptionBounds(dupUnsequenced).valid, false);

  // Duplicate occurrence index (1, 1)
  const dupOccurrenceId = makeBoundedUpstreamEvidence({ occurrences: 2 });
  dupOccurrenceId.upstream_known_errors[1].occurrence = 1;
  assert.equal(inspectUpstreamExceptionBounds(dupOccurrenceId).valid, false);

  // Contradictory asset_version across records
  const contradictoryAssetVer = makeBoundedUpstreamEvidence({ occurrences: 2 });
  contradictoryAssetVer.upstream_known_errors[1].asset_version = 'different_version_hash';
  contradictoryAssetVer.upstream_known_errors[1].script_url =
    'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=different_version_hash';
  assert.equal(inspectUpstreamExceptionBounds(contradictoryAssetVer).valid, false);

  // Duplicate/contradictory qualification_limitations entries
  const dupLimitations = makeBoundedUpstreamEvidence({ occurrences: 1 });
  dupLimitations.qualification_limitations.push({ ...dupLimitations.qualification_limitations[0] });
  assert.equal(inspectUpstreamExceptionBounds(dupLimitations).valid, false);

  // Empty upstream_known_errors while limitation or dirty client flag remains
  const dirtyEmpty = makeBoundedUpstreamEvidence({ occurrences: 1 });
  dirtyEmpty.upstream_known_errors = [];
  assert.equal(inspectUpstreamExceptionBounds(dirtyEmpty).valid, false);

  // Forged runtime_health claiming clean client runtime over upstream error
  const forgedRuntimeHealth = makeBoundedUpstreamEvidence({ occurrences: 1 });
  forgedRuntimeHealth.runtime_health.entry_detail_client_script_clean = true;
  assert.equal(inspectUpstreamExceptionBounds(forgedRuntimeHealth).valid, false);
});

test('consistent 25-PASS + 1-FAIL summary fails gate WITHOUT false Contradictory summary error', () => {
  const ev = makeCleanEvidence();
  ev.status = 'FAIL';
  ev.cases.find(c => c.id === 'authorized-entry-navigation').status = 'FAIL';
  ev.summary = { PASS: 25, FAIL: 1, NOT_PROVEN: 0 };
  ev.errors = [{ id: 'authorized-entry-navigation', error: 'Scenario failed' }];
  ev.runtime_health.complete_runtime_health_proven = false;
  const completion = inspectCaseCompletion(ev);
  assert.equal(completion.complete, false);
  assert.ok(!completion.problems.includes('Contradictory summary'), 'Consistent failing summary must not be mislabeled contradictory');
  assert.ok(completion.problems.includes('Summary reflects non-PASS scenarios'));
  assert.ok(completion.problems.includes('Non-PASS scenario: authorized-entry-navigation=FAIL'));
  assert.equal(inspectQualificationGate(ev, { ...cleanRunner, exit_code: 1 }, { identity, stepOutcome: 'failure' }).pass, false);
});

test('detects genuinely contradictory summary when PASS:26 is forged over a FAIL case', () => {
  const ev = makeCleanEvidence();
  ev.cases[0].status = 'FAIL';
  ev.summary = { PASS: 26, FAIL: 0, NOT_PROVEN: 0 };
  const completion = inspectCaseCompletion(ev);
  assert.equal(completion.complete, false);
  assert.ok(completion.problems.includes('Contradictory summary'));
  assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
});

test('detects wrong counter arithmetic or status-vs-summary contradiction', () => {
  const wrongSum = makeCleanEvidence();
  wrongSum.summary = { PASS: 26, FAIL: 1, NOT_PROVEN: 0 };
  assert.equal(inspectSummaryConsistency(wrongSum).contradictory, true);
  assert.ok(inspectCaseCompletion(wrongSum).problems.includes('Contradictory summary'));

  const wrongStatusPass = makeCleanEvidence();
  wrongStatusPass.status = 'PASS';
  wrongStatusPass.errors = [{ id: 'x', error: 'boom' }];
  assert.equal(inspectSummaryConsistency(wrongStatusPass).contradictory, true);

  const wrongStatusFail = makeCleanEvidence();
  wrongStatusFail.status = 'FAIL';
  assert.equal(inspectSummaryConsistency(wrongStatusFail).contradictory, true);
});

test('rejects missing, empty, or non-integer summary even when all 26 cases are PASS', () => {
  for (const badSummary of [undefined, null, [], {}, { PASS: 26, FAIL: 0 }, { PASS: '26', FAIL: 0, NOT_PROVEN: 0 }, { PASS: 26, FAIL: -1, NOT_PROVEN: 1 }]) {
    const ev = makeCleanEvidence();
    ev.summary = badSummary;
    const completion = inspectCaseCompletion(ev);
    assert.equal(completion.complete, false);
    assert.ok(completion.problems.includes('Summary is missing or malformed'));
    assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
  }
});

test('rejects upstream known error if attributed to any scenario other than authorized-entry-navigation', () => {
  for (const disallowedScenario of ['permission-isolation', 'live-refresh-shortcode', 'title-before-shortcode', null]) {
    const ev = makeBoundedUpstreamEvidence();
    ev.upstream_known_errors[0].scenario = disallowedScenario;
    assert.equal(inspectUpstreamExceptionBounds(ev).valid, false);
    assert.equal(inspectCaseCompletion(ev).complete, false);
    assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);
  }
});

test('rejects upstream known error if explicit limitation or negative control is omitted or if client JS is claimed clean', () => {
  const noLimitation = makeBoundedUpstreamEvidence();
  noLimitation.qualification_limitations = [];
  assert.equal(inspectCaseCompletion(noLimitation).complete, false);

  const claimedCleanJs = makeBoundedUpstreamEvidence();
  claimedCleanJs.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO).observations.entry_detail_client_script_clean = true;
  assert.equal(inspectCaseCompletion(claimedCleanJs).complete, false);

  const noNegativeControl = makeBoundedUpstreamEvidence();
  noNegativeControl.pageerror_negative_control = { status: 'NOT_RUN' };
  assert.equal(inspectCaseCompletion(noNegativeControl).complete, false);

  // Modern live artifacts (carrying upstream_asset_responses) require both local_asset_sha256 and browser_response_sha256
  // AND an unambiguous matching HTTP 200/304 witness for the same (pathname, asset_version) inside upstream_asset_responses.
  const matchingObs = {
    url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5',
    pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    status: 200,
    byte_length: 104006,
    sha256: sampleSha,
  };
  const modernValid = makeBoundedUpstreamEvidence({ occurrences: 1, includeHashes: true });
  modernValid.upstream_asset_responses = [matchingObs];
  assert.equal(inspectUpstreamExceptionBounds(modernValid).valid, true);
  assert.equal(inspectQualificationGate(modernValid, cleanRunner, { identity, stepOutcome: 'success' }).pass, true);

  const modernMissingBrowserHash = structuredClone(modernValid);
  delete modernMissingBrowserHash.upstream_known_errors[0].browser_response_sha256;
  assert.equal(inspectUpstreamExceptionBounds(modernMissingBrowserHash).valid, false);
  assert.equal(inspectQualificationGate(modernMissingBrowserHash, cleanRunner, { identity, stepOutcome: 'success' }).pass, false);

  const modernEmptyResponses = structuredClone(modernValid);
  modernEmptyResponses.upstream_asset_responses = [];
  assert.equal(inspectUpstreamExceptionBounds(modernEmptyResponses).valid, false);

  const modernWrongAssetVer = structuredClone(modernValid);
  modernWrongAssetVer.upstream_asset_responses = [{ ...matchingObs, asset_version: 'new-ver' }];
  assert.equal(inspectUpstreamExceptionBounds(modernWrongAssetVer).valid, false);

  const modernDivergentHash = structuredClone(modernValid);
  modernDivergentHash.upstream_asset_responses = [matchingObs, { ...matchingObs, sha256: 'f'.repeat(64) }];
  assert.equal(inspectUpstreamExceptionBounds(modernDivergentHash).valid, false);

  const modernBadStatus = structuredClone(modernValid);
  modernBadStatus.upstream_asset_responses = [{ ...matchingObs, status: 500 }];
  assert.equal(inspectUpstreamExceptionBounds(modernBadStatus).valid, false);

  // F-18/R-4: missing script_url, extra query param on obs.url, and foreign origin (even matching both sides) must fail.
  const missingScriptUrl = structuredClone(modernValid);
  delete missingScriptUrl.upstream_known_errors[0].script_url;
  assert.equal(inspectUpstreamExceptionBounds(missingScriptUrl).valid, false);

  const extraQueryWitness = structuredClone(modernValid);
  extraQueryWitness.upstream_asset_responses = [{ ...matchingObs, url: `${matchingObs.url}&tampered=1` }];
  assert.equal(inspectUpstreamExceptionBounds(extraQueryWitness).valid, false);

  const foreignOriginBoth = structuredClone(modernValid);
  const foreignUrl = 'http://127.0.0.1:9090/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5';
  foreignOriginBoth.upstream_known_errors[0].script_url = foreignUrl;
  foreignOriginBoth.upstream_asset_responses = [{ ...matchingObs, url: foreignUrl }];
  assert.equal(inspectUpstreamExceptionBounds(foreignOriginBoth).valid, false);

  // Coordinated full-artifact origin forgery: rewriting destination, script_url, AND obs.url together
  // must be rejected when external authoritative expectedOrigin (WU21_BASE_URL) is supplied.
  const coordinatedForgery = structuredClone(modernValid);
  coordinatedForgery.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO).observations.destination =
    'http://127.0.0.1:9090/wu21-frontend-inbox/?page=gravityflow-inbox&view=entry&id=1&lid=25';
  coordinatedForgery.upstream_known_errors[0].script_url = foreignUrl;
  coordinatedForgery.upstream_asset_responses = [{ ...matchingObs, url: foreignUrl }];
  assert.equal(inspectUpstreamExceptionBounds(coordinatedForgery, { expectedOrigin: 'http://127.0.0.1:8080' }).valid, false);
  assert.equal(inspectQualificationGate(coordinatedForgery, cleanRunner, {
    identity,
    stepOutcome: 'success',
    expectedOrigin: 'http://127.0.0.1:8080',
  }).pass, false);
});
