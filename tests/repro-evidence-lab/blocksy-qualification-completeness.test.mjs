import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_UPSTREAM_EXCEPTION_CODE,
  ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
  EXPECTED_CASE_IDS,
  inspectCaseCompletion,
  inspectQualificationGate,
  inspectSummaryConsistency,
  inspectUpstreamExceptionBounds,
} from './blocksy-qualification-completeness.mjs';

const identity = { head_sha: 'eae9d9eaefede5b0dc8df9a778a9a4339c904254', run_id: '101', run_attempt: '1' };
const cleanRunner = { execution_identity: identity, exit_code: 0, log_exit_code: 0 };

function makeCleanEvidence() {
  return {
    status: 'PASS',
    run_finished: true,
    execution_identity: { ...identity },
    cases: EXPECTED_CASE_IDS.map(id => ({
      id,
      status: 'PASS',
      observations: id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO
        ? { entry_detail_client_script_clean: true, observed_upstream_known_error_count: 0 }
        : {},
    })),
    errors: [],
    page_errors: [],
    upstream_known_errors: [],
    qualification_limitations: [],
    pageerror_negative_control: { status: 'PASS', rejected: 2 },
    summary: { PASS: EXPECTED_CASE_IDS.length, FAIL: 0, NOT_PROVEN: 0 },
  };
}

function makeBoundedUpstreamEvidence() {
  const ev = makeCleanEvidence();
  const nav = ev.cases.find(c => c.id === ALLOWED_UPSTREAM_EXCEPTION_SCENARIO);
  nav.observations = {
    entry_detail_client_script_clean: false,
    observed_upstream_known_error_count: 1,
    claim_boundary: 'BOUNDED_URL_AND_PROTECTED_DOM_WITNESS_ONLY_UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_ERROR_PRESENT',
  };
  ev.upstream_known_errors = [{
    scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
    code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
    message: "Cannot read properties of null (reading 'getAttribute')",
    asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    line: 1,
    column: 66285,
    document: '/wu21-frontend-inbox/?view=entry&id=1&lid=25',
  }];
  ev.qualification_limitations = [{
    code: 'UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_DEFECT_ISOLATED',
    upstream_error_code: ALLOWED_UPSTREAM_EXCEPTION_CODE,
    affected_scenario: ALLOWED_UPSTREAM_EXCEPTION_SCENARIO,
    occurrences: 1,
    clean_entry_detail_client_js_proven: false,
    upstream_known_error_not_treated_as_navigation_or_authorization_proof: true,
  }];
  ev.pageerror_negative_control = { status: 'PASS', rejected: ["Cannot read properties of null (reading 'getAttribute')", 'GPP_UNRELATED_PAGE_ERROR_CONTROL'] };
  return ev;
}

test('accepts clean 26-PASS evidence with consistent summary', () => {
  const ev = makeCleanEvidence();
  assert.equal(inspectCaseCompletion(ev).complete, true);
  assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, true);
});

test('consistent 25-PASS + 1-FAIL summary fails gate WITHOUT false Contradictory summary error', () => {
  const ev = makeCleanEvidence();
  ev.status = 'FAIL';
  ev.cases.find(c => c.id === 'authorized-entry-navigation').status = 'FAIL';
  ev.summary = { PASS: 25, FAIL: 1, NOT_PROVEN: 0 };
  ev.errors = [{ id: 'authorized-entry-navigation', error: 'Scenario failed' }];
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

test('admits bounded upstream GF Entry Detail known error ONLY with explicit limitation and passing negative control', () => {
  const ev = makeBoundedUpstreamEvidence();
  assert.equal(inspectUpstreamExceptionBounds(ev).valid, true);
  assert.equal(inspectCaseCompletion(ev).complete, true);
  assert.equal(inspectQualificationGate(ev, cleanRunner, { identity, stepOutcome: 'success' }).pass, true);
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
});
