#!/usr/bin/env node
// GPP-23: bounded review aid, not runtime admission or a release gate.
import assert from 'node:assert/strict';

const lab = 'tests/repro-evidence-lab/';
const src = 'src/SRWF/GravityFlow/';
const contracts = [
  {
    id: 'inbox-membership',
    signals: ['get_inbox_entries', 'get_defaults', 'gravityflow_inbox_args', 'gravityflow_inbox_paging'],
    consumers: [src + 'Inbox2Shortcode.php'],
    behavior: 'Authenticated actor/form membership, stable count, complete unique entry identities, explicit query failure.',
    tests: [{file: lab + 'inbox2-installed-zip-browser.mjs', checks: ['real_installed_zip_with_native_authorized_task_identity_and_assets', 'installed_zip_25_authorized_single_form_fifo_pagination_and_search_reset', 'forged_form_and_native_page_ajax_targets_rejected', 'second_actor_exact_native_list_authorization_parity'], limitation: 'Second-actor oracle needs WU21 repair and actual runtime qualification.'}],
    fallback: 'Reject unverified/incomplete results; never expose stale or unauthorized cards.'
  },
  {
    id: 'inbox-task-model',
    signals: ['get_inbox_tasks', 'get_table_header_defs', 'Inbox_Service_Provider', 'TASK_MODEL', 'Gravity_Flow\\Gravity_Flow\\Inbox\\Models\\Task'],
    consumers: [src + 'Inbox2Shortcode.php', src + 'InboxTableHeaderPresentation.php'],
    behavior: 'Native task cells, table headers, and navigation match the authentic authorized list; private model remains migration debt.',
    tests: [{file: lab + 'inbox2-installed-zip-browser.mjs', checks: ['installed_shortcode_exact_final_native_task_model_cell_parity', 'final_native_cells_and_bounded_local_search', 'authentic_native_entry_detail_renderer_and_navigation']}],
    fallback: 'Do not admit unsupported native task model or guessed cell semantics.'
  },
  {
    id: 'native-inbox-composition',
    signals: ['gravityflow_shortcode_inbox', 'gravityflow/inbox', 'gravityflow_columns_inbox_table', 'gravityflow_inbox_field_value', 'gform-flyout--inbox-settings', 'inbox-setting--push-enabled'],
    consumers: [src + 'InboxPresentationAdapter.php', src + 'InboxTableHeaderPresentation.php'],
    behavior: 'Native Inbox identity, settings/push topology, keyboard, search and pagination remain host-owned.',
    tests: [{file: lab + 'native-inbox-baseline-capture.mjs', checks: ['Native/GPP paired capture and settings/push provenance']}, {file: lab + 'native-inbox-baseline-contract.mjs', checks: ['Static falsification of baseline evidence contract'], limitation: 'Static contract is not browser qualification.'}],
    fallback: 'Preserve native composition when relationship is absent or ambiguous.'
  },
  {
    id: 'entry-state-and-permission',
    signals: ['Gravity_Flow_API', 'get_current_step', 'get_status', 'Gravity_Flow_Entry_Detail', 'can_update', 'is_permission_granted', 'entry_detail', 'gravityflow_above_approval_buttons'],
    consumers: [src + 'BoundHostValueReader.php', src + 'InboxRuntimeReadinessService.php', src + 'EntryDetailRuntimeReadinessService.php', src + 'EntryDetailFullWidthPresentationAdapter.php'],
    behavior: 'Form-bound entry state; permitted assignee actions; non-assignee and editor fallbacks; native approval transition.',
    tests: [{file: lab + 'wu11-flow-dependency-contract.php', checks: ['Assignee/non-assignee/editor admission, Approval POST and User Input preservation'], limitation: 'Existing fixture is pinned to Flow 3.1.0; do not treat it as new-version proof.'}],
    fallback: 'Keep native editing and authorization; no guessed action eligibility.'
  },
  {
    id: 'entry-timeline',
    signals: ['gravityflow_timeline_notes', 'gravityflow_entry_detail_content_before', 'gravityflow_entry_detail_content_after', 'get_timeline_notes', 'get_timeline_note_step', 'gravityflow-note-body-wrap', 'gravityflow-note-meta'],
    consumers: [src + 'EntryDetailTimelineSemanticPresentation.php'],
    behavior: 'Native timeline note identity/order/body and one-to-one semantic decoration; reject missing/extra events or markup drift.',
    tests: [{file: lab + 'wu11-flow-dependency-contract.php', checks: ['Authentic timeline and missing/extra/wrapper/meta drift controls']}],
    fallback: 'Return undecorated native timeline when its contract is not proven.'
  }
];
// Broad symbols intentionally select all dependent pilot contracts.
contracts[0].signals.push('Gravity_Flow_API');
contracts[1].signals.push('Gravity_Flow_API');
contracts[4].signals.push('Gravity_Flow_API', 'Gravity_Flow_Entry_Detail', 'entry_detail');

function impact(signals) {
  const unique = [...new Set(signals.map(s => s.trim().toLowerCase()))];
  assert.ok(unique.length && unique.every(Boolean), 'Supply nonempty changed seam names.');
  const matches = unique.map(signal => ({signal, contracts: contracts.filter(c => c.signals.some(s => s.toLowerCase() === signal)).map(c => c.id)}));
  const unknown = matches.filter(m => !m.contracts.length).map(m => m.signal);
  const selected = new Set(matches.flatMap(m => m.contracts));
  return {status: 'REVIEW_REQUIRED', scope: 'PARTIAL_GRAVITY_FLOW_PILOT', qualification: 'NOT_RUN',
    matches, unknown, candidate_contracts: contracts.filter(c => unknown.length || selected.has(c.id)),
    limitation: 'Manual seam input; no transitive upstream diff coverage. Unmapped or indirect changes require broader review. No omitted contract is declared unaffected. Existing test pointers are not execution or admission.'};
}

function selfTest() {
  assert.equal(contracts.length, 5);
  assert.equal(new Set(contracts.map(c => c.id)).size, contracts.length);
  assert.deepEqual(impact(['get_inbox_entries']).candidate_contracts.map(c => c.id), ['inbox-membership']);
  assert.deepEqual(impact(['Gravity_Flow_API']).candidate_contracts.map(c => c.id), ['inbox-membership', 'inbox-task-model', 'entry-state-and-permission', 'entry-timeline']);
  assert.deepEqual(impact(['get_status', 'gravityflow_timeline_notes']).candidate_contracts.map(c => c.id), ['entry-state-and-permission', 'entry-timeline']);
  assert.equal(impact([' get_status ', 'GET_STATUS']).matches.length, 1);
  const unknown = impact(['get_status', 'unmapped_internal_change']);
  assert.equal(unknown.candidate_contracts.length, contracts.length);
  assert.deepEqual(unknown.unknown, ['unmapped_internal_change']);
  assert.equal(unknown.qualification, 'NOT_RUN');
  assert.throws(() => impact([]));
  assert.throws(() => impact([' ']));
  console.log('PASS: impact mapping, shared dependencies, normalization, unknown fail-closed, invalid input');
}

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--self-test') selfTest();
else if (args.length === 1 && args[0] === '--list') console.log(JSON.stringify({scope: 'PARTIAL_GRAVITY_FLOW_PILOT', qualification: 'NOT_RUN', contracts}, null, 2));
else if (!args.length || args.some(s => !s.trim() || s.startsWith('--'))) {
  console.error('Usage: node scripts/gravity-flow-impact.mjs --list | --self-test | <changed-seam> [changed-seam ...]');
  process.exitCode = 2;
} else console.log(JSON.stringify(impact(args), null, 2));
