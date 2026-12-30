import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PRINT_HOST_SEAM_GATE_SPECS,
  PRINT_QUALIFICATION_GATE_SPECS,
  REQUIRED_PRINT_HOST_SEAM_GATES,
  REQUIRED_PRINT_QUALIFICATION_HARD_GATES,
  computePrintQualificationGatesFromEvidence,
  evaluatePrintHostSeamGates,
  evaluatePrintQualificationArtifact,
  evaluatePrintQualificationHardGates,
} from './print-dispatch-gate-validator.mjs';

const sampleSha = 'a'.repeat(64);
const sampleHead = '3702de5ab3e81a8290ae54d6dffeeea99a33d025';

const validSeamWitness = () => ({
  path: 'gravityflow/assets/js/scripts-admin.min.js',
  sha256: sampleSha,
  print_page_lines: [1],
  print_page_definition_lines: [1],
  native_action_lines: [12],
  iframe_lines: [1],
  load_lines: [1],
  browser_print_lines: [1],
});

const validHostSeam = () => ({
  hard_gates: Object.fromEntries(REQUIRED_PRINT_HOST_SEAM_GATES.map(key => [key, true])),
  host_seam: {
    print_page_files: [validSeamWitness()],
    definition_files: [validSeamWitness()],
    native_action_files: [{
      path: 'gravityflow/gravityflow.php',
      sha256: 'b'.repeat(64),
      native_action_lines: [145],
    }],
    iframe_in_print_page_files: [validSeamWitness()],
  },
});

const validQualificationGates = () =>
  Object.fromEntries(REQUIRED_PRINT_QUALIFICATION_HARD_GATES.map(key => [key, true]));

const validQualificationArtifact = () => {
  const hostSeam = validHostSeam();
  return {
    repository: {
      full_name: 'rezahh107/Gravity-Presentation-Profiles',
      head: sampleHead,
    },
    host_seam: hostSeam.host_seam,
    page_errors: [],
    upstream_known_errors: [],
    upstream_asset_responses: [],
    observed_paths: {
      native_print_page: {
        id: 'WU12-DISPATCH-001',
        status: 'PASS',
        details: {
          authentic_print_page_available: true,
          print_page_invocations: 1,
          print_page_runtime_source_length: 420,
          native_requests: [{
            url: 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=25&gpp_presentation=dossier',
            method: 'GET',
            action: 'gravityflow_print_entries',
            lid: '25',
            presentation: 'dossier',
          }],
          native_response_status: 200,
          matching_iframes_created: 1,
          matching_iframe_loads: 1,
          unrelated_iframe_did_not_release_busy: true,
          duplicate_activation_blocked: true,
          native_frame_browser_print_handoffs: 1,
          parent_window_print_calls: 0,
        },
      },
      print_page_unavailable_fallback: {
        id: 'WU12-DISPATCH-002',
        status: 'PASS',
        details: {
          window_open_calls: 1,
          url_preserved: true,
          target: '_blank',
          features: 'noopener',
          parent_native_requests_created_by_stubbed_fallback: 0,
          matching_parent_iframes_created: 0,
          parent_window_print_calls: 0,
          native_frame_print_handoffs: 0,
          busy_released_without_claiming_print_success: true,
        },
      },
      print_page_exception: {
        id: 'WU12-DISPATCH-003',
        status: 'PASS',
        details: {
          native_dispatch_attempts: 1,
          busy_entered: true,
          busy_released: true,
          fallback_calls: 0,
          native_requests_after_throw: 0,
          matching_iframes_after_throw: 0,
          parent_window_print_calls: 0,
          native_frame_print_handoffs: 0,
          auto_retry: false,
        },
      },
      bounded_timeout_recovery: {
        id: 'PRINT-UTILITY-UX-005',
        status: 'PASS',
        details: {
          dispatches: 1,
          auto_retry: false,
          unlocked: true,
        },
      },
      authorization_recheck: {
        id: 'WU19-BROWSER-005',
        status: 'PASS',
        details: {
          fresh_print_denied: true,
          gpp_composer_executed: false,
        },
      },
    },
    hard_gates: validQualificationGates(),
  };
};

test('every host-seam and qualification gate has explicit requirement-to-evidence traceability metadata', () => {
  assert.equal(PRINT_HOST_SEAM_GATE_SPECS.length, 4);
  for (const spec of PRINT_HOST_SEAM_GATE_SPECS) {
    assert.ok(spec.id && spec.requirement_source && spec.required_property && spec.evidence_field);
  }
  assert.equal(PRINT_QUALIFICATION_GATE_SPECS.length, 14);
  for (const spec of PRINT_QUALIFICATION_GATE_SPECS) {
    assert.ok(spec.id && spec.requirement_source && spec.required_property && spec.evidence_path);
  }
});

test('accepts complete all-true boolean hostSeam hard_gates backed by file/sha256/line witnesses', () => {
  const verdict = evaluatePrintHostSeamGates(validHostSeam());
  assert.equal(verdict.valid, true);
  assert.deepEqual(verdict.problems, []);
});

test('rejects forged all-true hostSeam hard_gates when backing file/sha256/line evidence is missing or incomplete', () => {
  const missingSeam = validHostSeam();
  delete missingSeam.host_seam;
  assert.equal(evaluatePrintHostSeamGates(missingSeam).valid, false);

  for (const key of ['print_page_files', 'definition_files', 'native_action_files', 'iframe_in_print_page_files']) {
    const emptyWitness = validHostSeam();
    emptyWitness.host_seam[key] = [];
    const verdict = evaluatePrintHostSeamGates(emptyWitness);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.some(p => p.includes(key)));
  }

  for (const lineKey of ['print_page_definition_lines', 'iframe_lines', 'load_lines', 'browser_print_lines']) {
    const missingLineProof = validHostSeam();
    missingLineProof.host_seam.iframe_in_print_page_files[0][lineKey] = [];
    assert.equal(evaluatePrintHostSeamGates(missingLineProof).valid, false);
  }

  const badSha = validHostSeam();
  badSha.host_seam.definition_files[0].sha256 = 'not-a-sha256';
  assert.equal(evaluatePrintHostSeamGates(badSha).valid, false);
});

test('rejects absent hostSeam or absent hard_gates', () => {
  for (const bad of [undefined, null, 'string', [], {}, { hard_gates: undefined }, { hard_gates: null }, { hard_gates: [] }]) {
    const verdict = evaluatePrintHostSeamGates(bad);
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.length > 0);
  }
});

test('rejects empty hard_gates object (no vacuous every(Boolean) pass)', () => {
  const verdict = evaluatePrintHostSeamGates({ hard_gates: {}, host_seam: validHostSeam().host_seam });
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

test('evaluatePrintQualificationArtifact independently verifies all 14 gates against observed_paths and rejects forged booleans or page errors', () => {
  const base = validQualificationArtifact();
  const host = validHostSeam();
  const cleanVerdict = evaluatePrintQualificationArtifact(base, { hostSeam: host });
  assert.equal(cleanVerdict.valid, true, JSON.stringify(cleanVerdict.problems));
  assert.deepEqual(
    computePrintQualificationGatesFromEvidence(base, { hostSeam: host }),
    validQualificationGates()
  );

  // Uncaught browser page error must fail qualification even if all 14 hard_gates are true.
  const withPageError = structuredClone(base);
  withPageError.page_errors = ['TypeError: unexpected failure'];
  assert.equal(evaluatePrintQualificationArtifact(withPageError, { hostSeam: host }).valid, false);

  // Valid upstream_known_errors record with matching local/browser SHA-256 and HTTP 200 witness passes.
  const validKnownRecord = {
    code: 'UPSTREAM_GF_KNOWN_ERROR_OBSERVED',
    message: "Cannot read properties of null (reading 'getAttribute')",
    asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    script_url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5',
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    local_asset_sha256: sampleSha,
    browser_response_sha256: sampleSha,
    line: 1,
    column: 66285,
    document: '/wp-admin/admin.php?view=entry&id=1&lid=25',
  };
  const validHttpObs = {
    url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5',
    pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
    asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
    status: 200,
    byte_length: 104006,
    sha256: sampleSha,
  };
  const withValidUpstream = structuredClone(base);
  withValidUpstream.upstream_known_errors = [validKnownRecord];
  withValidUpstream.upstream_asset_responses = [validHttpObs];
  assert.equal(evaluatePrintQualificationArtifact(withValidUpstream, { hostSeam: host }).valid, true);

  // Deleting upstream_known_errors or upstream_asset_responses completely must fail closed.
  const deletedKnownField = structuredClone(base);
  delete deletedKnownField.upstream_known_errors;
  const deletedKnownVerdict = evaluatePrintQualificationArtifact(deletedKnownField, { hostSeam: host });
  assert.equal(deletedKnownVerdict.valid, false);
  assert.ok(deletedKnownVerdict.problems.some(p => p.includes('upstream_known_errors')));

  const deletedResponsesField = structuredClone(base);
  delete deletedResponsesField.upstream_asset_responses;
  const deletedResponsesVerdict = evaluatePrintQualificationArtifact(deletedResponsesField, { hostSeam: host });
  assert.equal(deletedResponsesVerdict.valid, false);
  assert.ok(deletedResponsesVerdict.problems.some(p => p.includes('upstream_asset_responses')));

  // Missing, wrong-version, divergent, or non-OK HTTP witness for a known error must fail.
  for (const badResponses of [
    [],
    [{ ...validHttpObs, asset_version: 'other-ver' }],
    [validHttpObs, { ...validHttpObs, sha256: 'f'.repeat(64) }],
    [{ ...validHttpObs, status: 500 }],
  ]) {
    const forged = structuredClone(withValidUpstream);
    forged.upstream_asset_responses = badResponses;
    const verdict = evaluatePrintQualificationArtifact(forged, { hostSeam: host });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.some(p => p.includes('upstream_asset_responses')));
  }

  // Non-array, malformed, hash-missing, script_url-missing, or hash-mismatched upstream_known_errors must fail.
  for (const badUpstream of [
    'not-an-array',
    [{ code: 'OTHER' }],
    [(() => { const r = { ...validKnownRecord }; delete r.script_url; return r; })()],
    [(() => { const r = { ...validKnownRecord }; delete r.browser_response_sha256; return r; })()],
    [{ ...validKnownRecord, browser_response_sha256: 'f'.repeat(64) }],
  ]) {
    const forged = structuredClone(withValidUpstream);
    forged.upstream_known_errors = badUpstream;
    const verdict = evaluatePrintQualificationArtifact(forged, { hostSeam: host });
    assert.equal(verdict.valid, false);
    assert.ok(verdict.problems.some(p => p.includes('upstream_known_errors')));
  }

  // F-18/R-4: foreign-origin pair and extra-query-param HTTP witness must fail against native_requests[0].url origin.
  const foreignUrl = 'http://127.0.0.1:9090/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5';
  const forgedForeign = structuredClone(withValidUpstream);
  forgedForeign.upstream_known_errors[0].script_url = foreignUrl;
  forgedForeign.upstream_asset_responses[0].url = foreignUrl;
  assert.equal(evaluatePrintQualificationArtifact(forgedForeign, { hostSeam: host }).valid, false);

  const forgedExtraQuery = structuredClone(withValidUpstream);
  forgedExtraQuery.upstream_asset_responses[0].url = `${validHttpObs.url}&tampered=1`;
  assert.equal(evaluatePrintQualificationArtifact(forgedExtraQuery, { hostSeam: host }).valid, false);

  // Coordinated full-artifact origin forgery rejected against external authoritative expectedOrigin.
  const forgedCoordinated = structuredClone(withValidUpstream);
  forgedCoordinated.observed_paths.native_print_page.details.native_requests[0].url =
    'http://127.0.0.1:9090/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=25&gpp_presentation=dossier';
  forgedCoordinated.upstream_known_errors[0].script_url = foreignUrl;
  forgedCoordinated.upstream_asset_responses[0].url = foreignUrl;
  assert.equal(evaluatePrintQualificationArtifact(forgedCoordinated, {
    hostSeam: host,
    expectedOrigin: 'http://127.0.0.1:8080',
  }).valid, false);

  // Per-gate evidence forgery falsifications (hard_gates stays all-true while backing evidence is broken):
  const evidenceMutations = [
    ['exact_repo_head_captured', q => { q.repository.head = 'short-sha'; }],
    ['pinned_host_seam_source_observed', (q, h) => { h.host_seam.definition_files = []; }],
    ['authentic_print_page_available_and_invoked_once', q => { q.observed_paths.native_print_page.details.authentic_print_page_available = false; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].presentation = 'raw'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_response_status = 500; }],
    ['exact_native_request_identity_preserved', q => { delete q.observed_paths.native_print_page.details.native_response_status; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_response_status = null; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_response_status = undefined; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_response_status = '200'; }],
    // D07-F3: URL must be independently re-parsed and match pathname, exact single-valued query params, and print_page_argument.
    ['exact_native_request_identity_preserved', q => { delete q.observed_paths.native_print_page.details.native_requests[0].url; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/other.php?action=gravityflow_print_entries&lid=25&gpp_presentation=dossier'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=other_action&lid=25&gpp_presentation=dossier'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=99&gpp_presentation=dossier'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=25&gpp_presentation=raw'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=gravityflow_print_entries&action=evil&lid=25&gpp_presentation=dossier'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=25&gpp_presentation=dossier&extra=1'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'http://127.0.0.1:8080/wp-admin/admin-ajax.php?action=gravityflow_print_entries&lid=25&gpp_presentation=dossier#frag'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.native_requests[0].url = 'not-a-url'; }],
    ['exact_native_request_identity_preserved', q => { q.observed_paths.native_print_page.details.print_page_argument = 'http://127.0.0.1:8080/wp-admin/other.php'; }],
    ['matching_iframe_creation_and_load_observed', q => { q.observed_paths.native_print_page.details.matching_iframe_loads = 0; }],
    ['unrelated_iframe_does_not_release_busy', q => { q.observed_paths.native_print_page.details.unrelated_iframe_did_not_release_busy = false; }],
    ['duplicate_activation_guarded', q => { q.observed_paths.native_print_page.details.duplicate_activation_blocked = false; }],
    ['native_iframe_reaches_browser_print_handoff', q => { q.observed_paths.native_print_page.details.native_frame_browser_print_handoffs = 0; }],
    ['gpp_parent_does_not_call_window_print', q => { q.observed_paths.native_print_page.details.parent_window_print_calls = 1; }],
    ['fallback_same_url_single_dispatch', q => { q.observed_paths.print_page_unavailable_fallback.details.features = ''; }],
    ['fallback_has_no_parallel_iframe_or_browser_print_state_machine', q => { q.observed_paths.print_page_unavailable_fallback.details.native_frame_print_handoffs = 1; }],
    ['native_exception_releases_without_fallback_or_retry', q => { q.observed_paths.print_page_exception.details.busy_entered = false; }],
    ['bounded_timeout_recovery_without_retry', q => { q.observed_paths.bounded_timeout_recovery.details.unlocked = false; }],
    ['native_authorization_rechecked_on_print_request', q => { q.observed_paths.authorization_recheck.details.gpp_composer_executed = true; }],
  ];

  for (const [gateId, mutate] of evidenceMutations) {
    const q = structuredClone(base);
    const h = structuredClone(host);
    mutate(q, h);
    const verdict = evaluatePrintQualificationArtifact(q, { hostSeam: h });
    assert.equal(verdict.valid, false, `Forged gate ${gateId} unexpectedly passed`);
    assert.ok(
      verdict.problems.some(p => p.includes(gateId)),
      `Expected problem referencing ${gateId}, got ${JSON.stringify(verdict.problems)}`
    );
  }
});
