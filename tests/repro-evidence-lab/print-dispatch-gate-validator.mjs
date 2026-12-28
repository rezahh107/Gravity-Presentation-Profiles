export const REQUIRED_PRINT_HOST_SEAM_GATES = Object.freeze([
  'print_page_source_observed',
  'print_page_definition_observed',
  'native_print_action_source_observed',
  'iframe_behavior_in_print_page_source_observed',
]);

export const REQUIRED_PRINT_QUALIFICATION_HARD_GATES = Object.freeze([
  'exact_repo_head_captured',
  'pinned_host_seam_source_observed',
  'authentic_print_page_available_and_invoked_once',
  'exact_native_request_identity_preserved',
  'matching_iframe_creation_and_load_observed',
  'unrelated_iframe_does_not_release_busy',
  'duplicate_activation_guarded',
  'native_iframe_reaches_browser_print_handoff',
  'gpp_parent_does_not_call_window_print',
  'fallback_same_url_single_dispatch',
  'fallback_has_no_parallel_iframe_or_browser_print_state_machine',
  'native_exception_releases_without_fallback_or_retry',
  'bounded_timeout_recovery_without_retry',
  'native_authorization_rechecked_on_print_request',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

export function evaluatePrintHostSeamGates(hostSeam) {
  if (!isPlainObject(hostSeam)) {
    return { valid: false, problems: ['hostSeam: evidence object is missing or malformed'] };
  }
  return validateRequiredBooleanGateMap(
    hostSeam.hard_gates,
    REQUIRED_PRINT_HOST_SEAM_GATES,
    'hostSeam.hard_gates'
  );
}

export function evaluatePrintQualificationHardGates(hardGates) {
  return validateRequiredBooleanGateMap(
    hardGates,
    REQUIRED_PRINT_QUALIFICATION_HARD_GATES,
    'qualification.hard_gates'
  );
}
