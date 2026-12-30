import {
  extractCanonicalHttpOrigin,
  hasUnambiguousUpstreamHttpResponseWitness,
  isValidUpstreamGfErrorRecord,
  isValidUpstreamHttpObservation,
  parseCanonicalOrigin,
} from './upstream-gf-known-error.mjs';

export const PRINT_HOST_SEAM_GATE_SPECS = Object.freeze([
  Object.freeze({
    id: 'print_page_source_observed',
    requirement_source: 'src/SRWF/GravityFlow/PrintDossierPresentationAdapter.php + assets/js/srwf-gravity-flow-print-utility.js',
    required_property: 'Installed Gravity Flow source contains printPage symbol references with SHA-256 and line witnesses.',
    evidence_field: 'host_seam.print_page_files',
  }),
  Object.freeze({
    id: 'print_page_definition_observed',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (typeof window.printPage === "function")',
    required_property: 'Installed Gravity Flow source defines function printPage(...) with SHA-256 and definition line witnesses.',
    evidence_field: 'host_seam.definition_files',
  }),
  Object.freeze({
    id: 'native_print_action_source_observed',
    requirement_source: 'src/SRWF/GravityFlow/PrintDossierPresentationAdapter.php (action=gravityflow_print_entries)',
    required_property: 'Installed Gravity Flow source registers/handles native gravityflow_print_entries action with SHA-256 and line witnesses.',
    evidence_field: 'host_seam.native_action_files',
  }),
  Object.freeze({
    id: 'iframe_behavior_in_print_page_source_observed',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (matching iframe load -> busy release; host owns window.print)',
    required_property: 'A Gravity Flow file defining printPage also contains iframe creation, load-handler wiring, and .print() handoff lines.',
    evidence_field: 'host_seam.iframe_in_print_page_files',
  }),
]);

export const PRINT_QUALIFICATION_GATE_SPECS = Object.freeze([
  Object.freeze({
    id: 'exact_repo_head_captured',
    requirement_source: 'AGENTS.md (exact PR Head evidence binding)',
    required_property: 'Qualification artifact records the exact 40-hex-character Git commit SHA under test.',
    evidence_path: 'repository.head',
  }),
  Object.freeze({
    id: 'pinned_host_seam_source_observed',
    requirement_source: 'tests/repro-evidence-lab/inspect-print-dispatch-host-seam.php',
    required_property: 'All 4 host-seam gates and their installed Gravity Flow file/SHA-256/line witnesses are verified.',
    evidence_path: 'host_seam',
  }),
  Object.freeze({
    id: 'authentic_print_page_available_and_invoked_once',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (primary native printPage dispatch)',
    required_property: 'Authentic Entry Detail exposes window.printPage and clicking the GPP Print button invokes it exactly once.',
    evidence_path: 'observed_paths.native_print_page',
  }),
  Object.freeze({
    id: 'exact_native_request_identity_preserved',
    requirement_source: 'src/SRWF/GravityFlow/PrintDossierPresentationAdapter.php (admin-ajax.php?action=gravityflow_print_entries&lid=<id>&gpp_presentation=dossier)',
    required_property: 'Exactly one GET request is issued to gravityflow_print_entries with positive lid, gpp_presentation=dossier, and HTTP 200 status.',
    evidence_path: 'observed_paths.native_print_page.details.native_requests',
  }),
  Object.freeze({
    id: 'matching_iframe_creation_and_load_observed',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (MutationObserver matching iframe src + load release)',
    required_property: 'Native printPage creates and finishes loading at least one iframe whose normalized src matches the dispatched Print URL.',
    evidence_path: 'observed_paths.native_print_page.details.matching_iframes_created',
  }),
  Object.freeze({
    id: 'unrelated_iframe_does_not_release_busy',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (strict URL matching on observed iframes)',
    required_property: 'Appending an unrelated iframe while Busy is active does not prematurely release aria-busy="true".',
    evidence_path: 'observed_paths.native_print_page.details.unrelated_iframe_did_not_release_busy',
  }),
  Object.freeze({
    id: 'duplicate_activation_guarded',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (single-flight busy lock)',
    required_property: 'Re-clicking the Print button while Busy is active does not trigger a second printPage dispatch.',
    evidence_path: 'observed_paths.native_print_page.details.duplicate_activation_blocked',
  }),
  Object.freeze({
    id: 'native_iframe_reaches_browser_print_handoff',
    requirement_source: 'Gravity Flow native printPage onload -> contentWindow.print() contract',
    required_property: 'The loaded native Print iframe reaches its contentWindow.print() handoff for the matching Print URL.',
    evidence_path: 'observed_paths.native_print_page.details.native_frame_browser_print_handoffs',
  }),
  Object.freeze({
    id: 'gpp_parent_does_not_call_window_print',
    requirement_source: 'GPP architecture boundary (GPP never replaces host document construction or calls parent window.print)',
    required_property: 'Top-level Entry Detail window.print() call count remains zero.',
    evidence_path: 'observed_paths.native_print_page.details.parent_window_print_calls',
  }),
  Object.freeze({
    id: 'fallback_same_url_single_dispatch',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js + PrintDossierPresentationAdapter.php (window.open(u, "_blank", "noopener"))',
    required_property: 'When window.printPage is absent, fallback calls window.open once with the identical native URL, target="_blank", and "noopener".',
    evidence_path: 'observed_paths.print_page_unavailable_fallback',
  }),
  Object.freeze({
    id: 'fallback_has_no_parallel_iframe_or_browser_print_state_machine',
    requirement_source: 'GPP architecture boundary (no parallel GPP iframe or print engine)',
    required_property: 'Fallback creates zero parent iframes, zero parent/frame print() calls, zero extra parent Print requests, and releases Busy cleanly.',
    evidence_path: 'observed_paths.print_page_unavailable_fallback',
  }),
  Object.freeze({
    id: 'native_exception_releases_without_fallback_or_retry',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (try/catch synchronous recovery)',
    required_property: 'If printPage throws synchronously, Busy enters then releases without falling back to window.open, retrying, or creating iframes/requests.',
    evidence_path: 'observed_paths.print_page_exception',
  }),
  Object.freeze({
    id: 'bounded_timeout_recovery_without_retry',
    requirement_source: 'assets/js/srwf-gravity-flow-print-utility.js (bounded recovery timer)',
    required_property: 'If printPage never creates a matching iframe, Busy unlocks after the bounded timeout with dispatches===1 and auto_retry===false.',
    evidence_path: 'observed_paths.bounded_timeout_recovery',
  }),
  Object.freeze({
    id: 'native_authorization_rechecked_on_print_request',
    requirement_source: 'src/SRWF/GravityFlow/PrintDossierPresentationAdapter.php (gravityflow_print_entry_footer post-permission hook)',
    required_property: 'After permission revocation, a fresh native Print request is denied by Gravity Flow and the GPP dossier composer does not execute.',
    evidence_path: 'observed_paths.authorization_recheck',
  }),
]);

export const REQUIRED_PRINT_HOST_SEAM_GATES = Object.freeze(
  PRINT_HOST_SEAM_GATE_SPECS.map(spec => spec.id)
);

export const REQUIRED_PRINT_QUALIFICATION_HARD_GATES = Object.freeze(
  PRINT_QUALIFICATION_GATE_SPECS.map(spec => spec.id)
);

if (REQUIRED_PRINT_HOST_SEAM_GATES.length !== 4 || new Set(REQUIRED_PRINT_HOST_SEAM_GATES).size !== 4) {
  throw new Error('PRINT_HOST_SEAM_GATES_INVALID: expected 4 unique gates');
}
if (REQUIRED_PRINT_QUALIFICATION_HARD_GATES.length !== 14 || new Set(REQUIRED_PRINT_QUALIFICATION_HARD_GATES).size !== 14) {
  throw new Error('PRINT_QUALIFICATION_HARD_GATES_INVALID: expected 14 unique gates');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPositiveLineArray(value) {
  return Array.isArray(value) && value.length > 0 && value.every(n => Number.isInteger(n) && n >= 1);
}

function isValidSeamFileWitness(record, requiredLineKeys) {
  if (!isPlainObject(record)) return false;
  if (typeof record.path !== 'string' || !record.path.startsWith('gravityflow/') || record.path.length <= 'gravityflow/'.length) {
    return false;
  }
  if (typeof record.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(record.sha256)) {
    return false;
  }
  return requiredLineKeys.every(key => isPositiveLineArray(record[key]));
}

function validateSeamWitnessList(list, requiredLineKeys) {
  return Array.isArray(list) && list.length > 0 && list.every(item => isValidSeamFileWitness(item, requiredLineKeys));
}

export function validateRequiredBooleanGateMap(gateMap, requiredKeys, label = 'hard_gates') {
  if (!Array.isArray(requiredKeys) || requiredKeys.length === 0) {
    return { valid: false, problems: [`${label}: required gate specification is empty`] };
  }
  if (!isPlainObject(gateMap)) {
    return { valid: false, problems: [`${label}: gate map is missing or not a plain object`] };
  }
  const problems = [];
  const keys = Object.keys(gateMap);
  if (keys.length === 0) {
    problems.push(`${label}: gate map is empty`);
  }
  for (const key of requiredKeys) {
    if (!Object.hasOwn(gateMap, key)) {
      problems.push(`${label}: missing required gate ${key}`);
      continue;
    }
    const value = gateMap[key];
    if (typeof value !== 'boolean') {
      problems.push(`${label}: non-boolean gate ${key} (${typeof value})`);
      continue;
    }
    if (value !== true) {
      problems.push(`${label}: failed gate ${key}=false`);
    }
  }
  for (const key of keys) {
    if (!requiredKeys.includes(key)) {
      problems.push(`${label}: unexpected gate ${key}`);
    }
  }
  return { valid: problems.length === 0, problems };
}

export function inspectPrintHostSeamEvidence(seam) {
  if (!isPlainObject(seam)) {
    return { valid: false, problems: ['hostSeam.host_seam: file witness map is missing or not a plain object'] };
  }
  const problems = [];
  if (!validateSeamWitnessList(seam.print_page_files, ['print_page_lines'])) {
    problems.push('hostSeam.host_seam.print_page_files: missing valid file/sha256/line witness for print_page_source_observed');
  }
  if (!validateSeamWitnessList(seam.definition_files, ['print_page_lines', 'print_page_definition_lines'])) {
    problems.push('hostSeam.host_seam.definition_files: missing valid file/sha256/line witness for print_page_definition_observed');
  }
  if (!validateSeamWitnessList(seam.native_action_files, ['native_action_lines'])) {
    problems.push('hostSeam.host_seam.native_action_files: missing valid file/sha256/line witness for native_print_action_source_observed');
  }
  if (!validateSeamWitnessList(seam.iframe_in_print_page_files, [
    'print_page_definition_lines',
    'iframe_lines',
    'load_lines',
    'browser_print_lines',
  ])) {
    problems.push('hostSeam.host_seam.iframe_in_print_page_files: missing valid defining-file iframe/load/print witness for iframe_behavior_in_print_page_source_observed');
  }
  return { valid: problems.length === 0, problems };
}

export function evaluatePrintHostSeamGates(hostSeam) {
  if (!isPlainObject(hostSeam)) {
    return { valid: false, problems: ['hostSeam: evidence object is missing or malformed'] };
  }
  const gateCheck = validateRequiredBooleanGateMap(
    hostSeam.hard_gates,
    REQUIRED_PRINT_HOST_SEAM_GATES,
    'hostSeam.hard_gates'
  );
  const evidenceCheck = inspectPrintHostSeamEvidence(hostSeam.host_seam);
  const problems = [...gateCheck.problems, ...evidenceCheck.problems];
  return { valid: problems.length === 0, problems };
}

export function evaluatePrintQualificationHardGates(hardGates) {
  return validateRequiredBooleanGateMap(
    hardGates,
    REQUIRED_PRINT_QUALIFICATION_HARD_GATES,
    'qualification.hard_gates'
  );
}

function isCanonicalNativePrintRequest(nativeReq) {
  if (!isPlainObject(nativeReq) ||
      nativeReq.method !== 'GET' ||
      nativeReq.action !== 'gravityflow_print_entries' ||
      nativeReq.presentation !== 'dossier' ||
      typeof nativeReq.lid !== 'string' ||
      !/^[1-9]\d*$/.test(nativeReq.lid) ||
      typeof nativeReq.url !== 'string' ||
      nativeReq.url.length === 0) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(nativeReq.url);
  } catch {
    return false;
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.href !== nativeReq.url ||
      parsed.hash !== '' ||
      parsed.pathname !== '/wp-admin/admin-ajax.php') {
    return false;
  }
  const actionVals = parsed.searchParams.getAll('action');
  const lidVals = parsed.searchParams.getAll('lid');
  const presVals = parsed.searchParams.getAll('gpp_presentation');
  return [...parsed.searchParams.keys()].length === 3 &&
    actionVals.length === 1 && actionVals[0] === nativeReq.action &&
    lidVals.length === 1 && lidVals[0] === nativeReq.lid &&
    presVals.length === 1 && presVals[0] === nativeReq.presentation;
}

export function computePrintQualificationGatesFromEvidence(qualification, { hostSeam } = {}) {
  const seamVerdict = hostSeam
    ? evaluatePrintHostSeamGates(hostSeam)
    : inspectPrintHostSeamEvidence(qualification?.host_seam);
  const paths = isPlainObject(qualification?.observed_paths) ? qualification.observed_paths : {};
  const nativeResult = paths.native_print_page;
  const fallbackResult = paths.print_page_unavailable_fallback;
  const exceptionResult = paths.print_page_exception;
  const timeoutResult = paths.bounded_timeout_recovery;
  const authResult = paths.authorization_recheck;

  const nativeReq = Array.isArray(nativeResult?.details?.native_requests) &&
    nativeResult.details.native_requests.length === 1
    ? nativeResult.details.native_requests[0]
    : null;

  return {
    exact_repo_head_captured:
      typeof qualification?.repository?.head === 'string' &&
      /^[0-9a-f]{40}$/.test(qualification.repository.head),
    pinned_host_seam_source_observed: seamVerdict.valid,
    authentic_print_page_available_and_invoked_once:
      nativeResult?.status === 'PASS' &&
      nativeResult.details?.authentic_print_page_available === true &&
      nativeResult.details?.print_page_invocations === 1 &&
      Number.isInteger(nativeResult.details?.print_page_runtime_source_length) &&
      nativeResult.details.print_page_runtime_source_length > 0,
    exact_native_request_identity_preserved:
      nativeResult?.status === 'PASS' &&
      isCanonicalNativePrintRequest(nativeReq) &&
      nativeResult.details?.native_response_status === 200 &&
      (!Object.hasOwn(nativeResult.details, 'print_page_argument') ||
        nativeResult.details.print_page_argument === nativeReq.url),
    matching_iframe_creation_and_load_observed:
      nativeResult?.status === 'PASS' &&
      Number.isInteger(nativeResult.details?.matching_iframes_created) &&
      nativeResult.details.matching_iframes_created >= 1 &&
      Number.isInteger(nativeResult.details?.matching_iframe_loads) &&
      nativeResult.details.matching_iframe_loads >= 1,
    unrelated_iframe_does_not_release_busy:
      nativeResult?.status === 'PASS' &&
      nativeResult.details?.unrelated_iframe_did_not_release_busy === true,
    duplicate_activation_guarded:
      nativeResult?.status === 'PASS' &&
      nativeResult.details?.duplicate_activation_blocked === true,
    native_iframe_reaches_browser_print_handoff:
      nativeResult?.status === 'PASS' &&
      Number.isInteger(nativeResult.details?.native_frame_browser_print_handoffs) &&
      nativeResult.details.native_frame_browser_print_handoffs >= 1,
    gpp_parent_does_not_call_window_print:
      nativeResult?.status === 'PASS' &&
      nativeResult.details?.parent_window_print_calls === 0,
    fallback_same_url_single_dispatch:
      fallbackResult?.status === 'PASS' &&
      fallbackResult.details?.window_open_calls === 1 &&
      fallbackResult.details?.url_preserved === true &&
      fallbackResult.details?.target === '_blank' &&
      fallbackResult.details?.features === 'noopener',
    fallback_has_no_parallel_iframe_or_browser_print_state_machine:
      fallbackResult?.status === 'PASS' &&
      fallbackResult.details?.matching_parent_iframes_created === 0 &&
      fallbackResult.details?.parent_window_print_calls === 0 &&
      fallbackResult.details?.native_frame_print_handoffs === 0 &&
      fallbackResult.details?.parent_native_requests_created_by_stubbed_fallback === 0 &&
      fallbackResult.details?.busy_released_without_claiming_print_success === true,
    native_exception_releases_without_fallback_or_retry:
      exceptionResult?.status === 'PASS' &&
      exceptionResult.details?.native_dispatch_attempts === 1 &&
      exceptionResult.details?.busy_entered === true &&
      exceptionResult.details?.busy_released === true &&
      exceptionResult.details?.fallback_calls === 0 &&
      exceptionResult.details?.auto_retry === false &&
      exceptionResult.details?.native_requests_after_throw === 0 &&
      exceptionResult.details?.matching_iframes_after_throw === 0 &&
      exceptionResult.details?.parent_window_print_calls === 0 &&
      exceptionResult.details?.native_frame_print_handoffs === 0,
    bounded_timeout_recovery_without_retry:
      timeoutResult?.status === 'PASS' &&
      timeoutResult.details?.dispatches === 1 &&
      timeoutResult.details?.auto_retry === false &&
      timeoutResult.details?.unlocked === true,
    native_authorization_rechecked_on_print_request:
      authResult?.status === 'PASS' &&
      authResult.details?.fresh_print_denied === true &&
      authResult.details?.gpp_composer_executed === false,
  };
}

export function evaluatePrintQualificationArtifact(qualification, {
  hostSeam,
  expectedOrigin: externalExpectedOrigin,
} = {}) {
  if (!isPlainObject(qualification)) {
    return { valid: false, problems: ['qualification: artifact is missing or malformed'] };
  }
  const problems = [];
  let externalOrigin = null;
  let invalidExternalOrigin = false;
  if (externalExpectedOrigin !== undefined) {
    externalOrigin = parseCanonicalOrigin(externalExpectedOrigin);
    if (!externalOrigin) {
      invalidExternalOrigin = true;
      problems.push('qualification: invalid authoritative expectedOrigin option');
    }
  } else if (process.env.WU21_BASE_URL !== undefined) {
    externalOrigin = extractCanonicalHttpOrigin(process.env.WU21_BASE_URL);
    if (!externalOrigin) {
      invalidExternalOrigin = true;
      problems.push('qualification: missing or invalid authoritative WU21_BASE_URL origin');
    }
  }
  if (hostSeam !== undefined) {
    const seamVerdict = evaluatePrintHostSeamGates(hostSeam);
    problems.push(...seamVerdict.problems);
  } else {
    const seamEvidence = inspectPrintHostSeamEvidence(qualification.host_seam);
    problems.push(...seamEvidence.problems);
  }

  const hardGateVerdict = evaluatePrintQualificationHardGates(qualification.hard_gates);
  problems.push(...hardGateVerdict.problems);

  if (!Array.isArray(qualification.page_errors) || qualification.page_errors.length !== 0) {
    problems.push('qualification.page_errors: must be an explicitly empty array of uncaught browser errors');
  }

  if (!Object.hasOwn(qualification, 'upstream_known_errors') ||
      !Array.isArray(qualification.upstream_known_errors)) {
    problems.push('qualification.upstream_known_errors: missing or non-array upstream_known_errors evidence field');
  }
  let allResponsesValid = false;
  if (!Object.hasOwn(qualification, 'upstream_asset_responses') ||
      !Array.isArray(qualification.upstream_asset_responses)) {
    problems.push('qualification.upstream_asset_responses: missing or non-array upstream_asset_responses HTTP witness field');
  } else {
    allResponsesValid = qualification.upstream_asset_responses.every(obs => isValidUpstreamHttpObservation(obs));
    if (!allResponsesValid) {
      problems.push('qualification.upstream_asset_responses: every entry must be a canonical HTTP observation matching its own URL pathname and asset_version');
    } else if (externalOrigin !== null &&
               !qualification.upstream_asset_responses.every(obs => new URL(obs.url).origin === externalOrigin)) {
      problems.push('qualification.upstream_asset_responses: observation URL origin contradicts authoritative host origin');
    }
  }
  const nativeOrigin = extractCanonicalHttpOrigin(
    qualification?.observed_paths?.native_print_page?.details?.native_requests?.[0]?.url
  );
  if (externalOrigin !== null && (!nativeOrigin || nativeOrigin !== externalOrigin)) {
    problems.push('qualification.observed_paths.native_print_page: native_requests[0].url origin contradicts authoritative host origin');
  }
  const expectedOrigin = invalidExternalOrigin ? null : (externalOrigin ?? nativeOrigin);
  if (Array.isArray(qualification.upstream_known_errors) && qualification.upstream_known_errors.length > 0) {
    if (!expectedOrigin) {
      if (!invalidExternalOrigin) {
        problems.push('qualification.upstream_known_errors: missing authoritative native_print_page request origin for script_url attribution');
      }
    } else if (!qualification.upstream_known_errors.every(item =>
          isValidUpstreamGfErrorRecord(item, { requireContentHashes: true, expectedOrigin }))) {
      problems.push('qualification.upstream_known_errors: every record must satisfy the closed schema with verified script_url, origin, and local/browser HTTP SHA-256 parity');
    } else if (Array.isArray(qualification.upstream_asset_responses) &&
               !qualification.upstream_known_errors.every(item =>
                 hasUnambiguousUpstreamHttpResponseWitness(item, qualification.upstream_asset_responses, { expectedOrigin }))) {
      problems.push('qualification.upstream_known_errors: every record must have an unambiguous matching full-URL HTTP 200/304 SHA-256 witness in upstream_asset_responses');
    }
  }

  const computed = computePrintQualificationGatesFromEvidence(qualification, { hostSeam });
  for (const key of REQUIRED_PRINT_QUALIFICATION_HARD_GATES) {
    if (computed[key] !== true) {
      problems.push(`qualification.observed_paths: independent evidence failed required gate ${key}`);
    }
    if (isPlainObject(qualification.hard_gates) &&
        typeof qualification.hard_gates[key] === 'boolean' &&
        qualification.hard_gates[key] !== computed[key]) {
      problems.push(`qualification.hard_gates: gate ${key}=${qualification.hard_gates[key]} contradicts backing evidence (${computed[key]})`);
    }
  }

  return { valid: problems.length === 0, problems, computed_gates: computed };
}
