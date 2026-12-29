import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  UPSTREAM_GF_KNOWN_ERROR,
  extractCanonicalHttpOrigin,
  hasUnambiguousUpstreamHttpResponseWitness,
  isValidUpstreamGfErrorRecord,
  isValidUpstreamHttpObservation,
} from './upstream-gf-known-error.mjs';

const root = process.env.WU21_ARTIFACT_DIR;
if (!root) throw new Error('Exact-head journey artifact directory missing.');
const authoritativeOrigin = extractCanonicalHttpOrigin(process.env.WU21_BASE_URL);
if (!authoritativeOrigin) {
  throw new Error('Missing or invalid authoritative WU21_BASE_URL for Blocksy frontend native print gate.');
}
const artifact = path.join(root, 'blocksy-frontend-native-print.json');
const data = JSON.parse(fs.readFileSync(artifact, 'utf8'));
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const ids = ['BLOCKSY-FRONTEND-PRINT-AUTHORIZED', 'BLOCKSY-FRONTEND-PRINT-UNASSIGNED-DENIED'];

function verify(d) {
  assert.equal(d.schema, 'BLOCKSY_FRONTEND_NATIVE_PRINT_V1');
  assert.equal(d.repository_head, head);
  assert.equal(d.theme, 'blocksy');
  assert.equal(d.theme_version, '2.1.59');
  assert.ok(Number.isInteger(d.selected_entry_id) && d.selected_entry_id > 0);
  assert.deepEqual(d.expected_case_ids, ids);
  assert.ok(Array.isArray(d.results));
  assert.equal(d.results.length, ids.length, 'Missing, duplicate or extra required Print scenarios.');
  assert.deepEqual(d.results.map(r => r.id), ids, 'Print case order and exact IDs must be preserved.');
  assert.ok(d.results.every(r => r.status === 'PASS' && r.details && !r.error));
  assert.deepEqual(d.page_errors, []);
  const positive = d.results[0].details;
  const negative = d.results[1].details;
  const request = positive.dispatched_native_request;
  assert.ok(request && request.method === 'GET');
  const url = new URL(request.url);
  assert.ok(url.protocol === 'http:' || url.protocol === 'https:');
  assert.equal(url.origin, authoritativeOrigin,
    'Dispatched native Print request origin contradicts authoritative WU21_BASE_URL origin.');
  const expectedOrigin = authoritativeOrigin;
  assert.ok(Array.isArray(d.upstream_known_errors));
  assert.ok(Array.isArray(d.upstream_asset_responses), 'Missing or malformed upstream_asset_responses HTTP witness field.');
  assert.ok(d.upstream_asset_responses.every(obs =>
    isValidUpstreamHttpObservation(obs) && new URL(obs.url).origin === authoritativeOrigin),
    'Malformed, URL-inconsistent, or foreign-origin entry in upstream_asset_responses.');
  assert.ok(d.upstream_known_errors.every(error =>
    isValidUpstreamGfErrorRecord(error, { requireContentHashes: true, expectedOrigin }) &&
    hasUnambiguousUpstreamHttpResponseWitness(error, d.upstream_asset_responses, { expectedOrigin })
  ));
  assert.ok(Array.isArray(d.qualification_limitations));
  if (d.upstream_known_errors.length > 0) {
    assert.equal(d.qualification_limitations.length, 1);
    assert.equal(d.qualification_limitations[0]?.code, 'UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_DEFECT_ISOLATED');
    assert.equal(d.qualification_limitations[0]?.upstream_error_code, UPSTREAM_GF_KNOWN_ERROR);
    assert.equal(d.qualification_limitations[0]?.occurrences, d.upstream_known_errors.length);
    assert.equal(d.qualification_limitations[0]?.clean_entry_detail_client_js_proven, false);
  } else {
    assert.deepEqual(d.qualification_limitations, []);
  }
  assert.ok(d.client_script_health && typeof d.client_script_health === 'object');
  assert.equal(d.client_script_health.unclassified_page_error_count, d.page_errors.length);
  assert.equal(d.client_script_health.upstream_known_error_count, d.upstream_known_errors.length);
  assert.equal(d.client_script_health.entry_detail_client_script_clean, d.upstream_known_errors.length === 0);
  assert.equal(d.client_script_health.complete_runtime_health_proven, d.upstream_known_errors.length === 0);
  assert.equal(d.pageerror_negative_control?.status, 'PASS');
  assert.equal(positive.entry_id, d.selected_entry_id);
  assert.equal(positive.authenticated_as, 'bootstrap_admin');
  assert.equal(positive.selected_entry_verified, true);
  assert.ok(['gravity_flow_printPage', 'supported_window_open_fallback'].includes(positive.dispatch));
  assert.equal(positive.print_page_available, positive.dispatch === 'gravity_flow_printPage');
  assert.equal(url.pathname, '/wp-admin/admin-ajax.php');
  assert.equal(url.searchParams.get('action'), 'gravityflow_print_entries');
  assert.equal(url.searchParams.get('lid'), String(d.selected_entry_id));
  assert.equal(url.searchParams.get('gpp_presentation'), 'dossier');
  assert.equal(positive.native_response_status, 200);
  assert.equal(positive.print_state, 'ready');
  assert.equal(positive.permission_trace, 'post_permission_seam_reached');
  assert.equal(positive.composition_trace, 'ready_two_pages');
  assert.equal(positive.protected_entry_witness_confirmed, true);
  assert.equal(positive.native_iframe_observed, positive.dispatch === 'gravity_flow_printPage');
  assert.equal(negative.entry_id, d.selected_entry_id);
  assert.equal(negative.independently_authenticated_as, 'srwf_participant');
  assert.equal(negative.native_session_verified, true);
  assert.equal(negative.same_print_request, true);
  assert.ok(Number.isInteger(negative.native_response_status) && negative.native_response_status >= 200);
  assert.equal(negative.explicit_native_permission_denial, true);
  assert.equal(negative.protected_entry_witness_absent, true);
  assert.equal(negative.post_permission_gpp_renderer_absent, true);
}
verify(data);

// Falsification: a forged PASS must not compensate for missing/duplicate or
// skipped cases, absent native HTTP evidence, absent explicit host denial, or
// malformed upstream known-error records.
const mutations = [
  d => d.results.pop(),
  d => d.results[1] = structuredClone(d.results[0]),
  d => d.results[1].status = 'SKIPPED',
  d => d.results[0].details.dispatched_native_request = null,
  d => d.results[0].details.composition_trace = 'unproven',
  d => d.results[1].details.explicit_native_permission_denial = false,
  d => d.results[1].details.native_session_verified = false,
  d => d.page_errors.push('unrelated page error'),
  d => d.upstream_known_errors.push({ code: 'OTHER' }),
  d => d.upstream_known_errors.push({ code: UPSTREAM_GF_KNOWN_ERROR, asset: '/wp-content/plugins/evil/bad.js' }),
  d => {
    if (d.upstream_known_errors.length > 0) {
      delete d.upstream_known_errors[0].browser_response_sha256;
    } else {
      d.upstream_known_errors.push({
        code: UPSTREAM_GF_KNOWN_ERROR,
        message: "Cannot read properties of null (reading 'getAttribute')",
        asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
        asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
        local_asset_sha256: 'a'.repeat(64),
        line: 1,
        column: 66285,
        document: '/inbox/?view=entry&id=1&lid=1',
      });
    }
  },
  d => delete d.upstream_known_errors,
  d => delete d.upstream_asset_responses,
  d => {
    if (d.upstream_known_errors.length > 0) d.upstream_asset_responses = [];
    else d.upstream_asset_responses = 'invalid';
  },
  d => {
    if (d.qualification_limitations.length > 0) d.qualification_limitations[0].occurrences += 1;
    else d.qualification_limitations.push({ code: 'FORGED' });
  },
  d => { d.client_script_health.entry_detail_client_script_clean = !d.client_script_health.entry_detail_client_script_clean; },
  d => d.pageerror_negative_control.status = 'NOT_RUN',
  d => {
    if (d.upstream_known_errors.length > 0 && d.upstream_asset_responses.length > 0) {
      for (const obs of d.upstream_asset_responses) {
        if (obs.url === d.upstream_known_errors[0].script_url) {
          obs.url = `${obs.url}&extra=1`;
        }
      }
    } else {
      d.upstream_asset_responses.push({
        url: 'http://127.0.0.1:8080/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5&extra=1',
        pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
        asset_version: 'other-ver',
        status: 200,
        byte_length: 100,
        sha256: 'a'.repeat(64),
      });
    }
  },
  d => {
    const foreignOrigin = 'http://127.0.0.1:9090';
    if (d.upstream_known_errors.length > 0 && d.upstream_asset_responses.length > 0) {
      const origUrl = d.upstream_known_errors[0].script_url;
      const parsed = new URL(origUrl);
      const foreignUrl = `${foreignOrigin}${parsed.pathname}${parsed.search}`;
      d.upstream_known_errors[0].script_url = foreignUrl;
      for (const obs of d.upstream_asset_responses) {
        if (obs.url === origUrl) obs.url = foreignUrl;
      }
    } else {
      const sha = 'a'.repeat(64);
      const foreignUrl = `${foreignOrigin}/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js?ver=aadb4fd5a52ecf204a2cc5cbd58b14b5`;
      d.upstream_known_errors.push({
        code: UPSTREAM_GF_KNOWN_ERROR,
        message: "Cannot read properties of null (reading 'getAttribute')",
        asset: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
        script_url: foreignUrl,
        asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
        local_asset_sha256: sha,
        browser_response_sha256: sha,
        line: 1,
        column: 66285,
        document: '/inbox/?view=entry&id=1&lid=1',
      });
      d.upstream_asset_responses.push({
        url: foreignUrl,
        pathname: '/wp-content/plugins/gravityforms/assets/js/dist/scripts-theme.min.js',
        asset_version: 'aadb4fd5a52ecf204a2cc5cbd58b14b5',
        status: 200,
        byte_length: 100,
        sha256: sha,
      });
      d.qualification_limitations = [{
        code: 'UPSTREAM_GF_ENTRY_DETAIL_SCRIPT_DEFECT_ISOLATED',
        upstream_error_code: UPSTREAM_GF_KNOWN_ERROR,
        occurrences: 1,
        clean_entry_detail_client_js_proven: false,
      }];
      d.client_script_health.upstream_known_error_count = 1;
      d.client_script_health.entry_detail_client_script_clean = false;
      d.client_script_health.complete_runtime_health_proven = false;
    }
  },
  // Coordinated full-artifact origin forgery: rewrite dispatched request AND all upstream URLs together.
  d => {
    const foreignOrigin = 'http://127.0.0.1:9090';
    const rewrite = raw => {
      const u = new URL(raw);
      return `${foreignOrigin}${u.pathname}${u.search}`;
    };
    d.results[0].details.dispatched_native_request.url = rewrite(d.results[0].details.dispatched_native_request.url);
    for (const err of d.upstream_known_errors) {
      err.script_url = rewrite(err.script_url);
    }
    for (const obs of d.upstream_asset_responses) {
      obs.url = rewrite(obs.url);
    }
  },
];
for (const mutate of mutations) {
  const copy = structuredClone(data);
  mutate(copy);
  assert.throws(() => verify(copy), 'Qualification gate accepted forged/incomplete result.');
}
for (const name of [
  'blocksy-frontend-print-before-click.png',
  'blocksy-frontend-print-unassigned-denied.png',
]) {
  assert.ok(fs.statSync(path.join(root, name)).size > 0, 'Missing actual browser capture: ' + name);
}
console.log('BLOCKSY_FRONTEND_NATIVE_PRINT_GATE_PASS cases=' + ids.length + ' falsification=' + mutations.length);
