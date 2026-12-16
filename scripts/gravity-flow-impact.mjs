#!/usr/bin/env node
// GPP-23: read-only change-impact review aid, not runtime admission or a release gate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const lab = 'tests/repro-evidence-lab/';
const src = 'src/SRWF/GravityFlow/';
const contracts = [
  {
    id: 'inbox-membership',
    signals: ['get_inbox_entries', 'get_defaults', 'gravityflow_inbox_args', 'gravityflow_inbox_paging'],
    consumers: [src + 'Inbox2Shortcode.php'],
    behavior: 'Authenticated actor/form membership, stable count, complete unique entry identities, explicit query failure.',
    tests: [{file: lab + 'inbox2-installed-zip-browser.mjs', checks: ['real_installed_zip_with_native_authorized_task_identity_and_assets', 'installed_zip_25_authorized_single_form_fifo_pagination_and_search_reset', 'forged_form_and_native_page_ajax_targets_rejected', 'second_actor_exact_native_list_authorization_parity'], limitation: 'Second-actor native-read success, authenticated identity and current empty-list parity are now explicit in the repository oracle; exact-host execution is still required.'}],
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
const wf = name => '.github/workflows/' + name + '.yml';
const test = (file, checks, limitation) => ({file: lab + file, checks: [checks], ...(limitation ? {limitation} : {})});
const byId = id => contracts.find(c => c.id === id);
function extend(id, {signals = [], consumers = [], tests = [], paths, workflows}) {
  const c = byId(id);
  c.signals.push(...signals); c.consumers.push(...consumers); c.tests.push(...tests);
  c.paths = paths; c.workflows = workflows.map(wf);
}
extend('inbox-membership', {signals: ['Gravity_Flow_API', 'Gravity_Flow_Inbox', 'workflow_step'], paths: ['^includes/class-api\\.php$', '^includes/pages/class-inbox\\.php$', '^includes/(inbox|assignees)/'], workflows: ['wu21-repro-evidence-lab']});
extend('inbox-task-model', {signals: ['Gravity_Flow_API', 'Gravity_Flow_Inbox'], paths: ['^includes/(inbox|blocks)/', '^includes/class-api\\.php$', '^includes/pages/class-inbox\\.php$'], workflows: ['wu21-repro-evidence-lab', 'p1c-atomic-qualification']});
extend('native-inbox-composition', {signals: ['Gravity_Flow_Inbox', 'gravityflow-inbox', 'ag-grid', 'ag-root'], consumers: [src+'InboxBlockCompositionBridge.php', src+'InboxOperationalPaint.php', 'assets/css/srwf-gravity-flow-inbox.css', 'assets/css/srwf-gravity-flow-inbox-native.css'], tests: [test('inbox-table-header-browser.mjs','Native table header and presentation'), test('blocksy-free-inbox-qualification.mjs','Authentic full-page native Inbox')], paths: ['^includes/(inbox|blocks)/', '^includes/pages/class-inbox\\.php$', '(^|/)inbox[^/]*\\.(css|js)$', '^assets/(css|js)/'], workflows: ['wu21-repro-evidence-lab', 'blocksy-free-inbox-smoke']});
extend('entry-state-and-permission', {signals: ['Gravity_Flow_Step_Approval','get_actions','workflow_detail_status_box_actions','maybe_show_instructions','workflow_status'], consumers: [src+'EntryDetailPresentationAdapter.php', src+'EntryDetailRequestReachability.php', src+'EntryDetailFieldVisibility.php'], tests: [test('wu18-browser-tests.mjs','Authentic Entry Detail actor and action-state behavior')], paths: ['^includes/(assignees|steps)/', '^includes/class-(api|common)\\.php$', '^includes/pages/class-entry-(detail|editor)\\.php$'], workflows: ['wu21-repro-evidence-lab', 'wu18-entry-detail-runtime', 'srwf-journey-host-qualification']});
extend('entry-timeline', {signals: ['Gravity_Flow_API','Gravity_Flow_Entry_Detail','entry_detail','maybe_show_timeline'], consumers: ['assets/css/srwf-gravity-flow-entry-detail-full-width-timeline.css'], tests: [test('wu18-entry-detail-timeline-semantic-browser-control.mjs','Timeline presentation and native note integrity')], paths: ['^includes/class-(api|common)\\.php$', '^includes/pages/class-entry-detail\\.php$', '(^|/)entry-detail[^/]*\\.(css|js)$'], workflows: ['wu21-repro-evidence-lab','wu18-entry-detail-runtime']});
contracts.push(
  {id:'inbox-refresh-geometry', signals:['gravityflow_columns_inbox_table','gravityflow_shortcode_inbox','gravityflow/inbox','THEME_JS','ag-grid','ag-root','gravityflow-inbox'],
    consumers:[src+'InboxInitialGeometryGuard.php',src+'InboxManualRefreshControl.php','assets/js/gravity-flow-inbox-manual-refresh.js','assets/js/srwf-gravity-flow-inbox-initial-geometry-guard.js','assets/js/gpp-inbox2.js'],
    behavior:'Native refresh, stable geometry and accessible focus; stale/failed reads cannot resurrect old cards.', fallback:'Keep native controls and clear unsafe stale data.',
    tests:[test('manual-inbox-refresh-browser-test.mjs','Native manual refresh'),test('wu11-ag-grid-host-contract.mjs','Actual grid geometry/lifecycle'),test('live-refresh-qualification-browser.mjs','Native live refresh resilience')], paths:['^includes/(inbox|blocks)/','^includes/pages/class-inbox\\.php$','^assets/(css|js)/','(^|/)inbox[^/]*\\.(css|js)$'], workflows:[wf('wu21-repro-evidence-lab')]},
  {id:'entry-detail-layout', signals:['Gravity_Flow_Entry_Detail','entry_detail','gravityflow_entry_detail_content_before','gravityflow_entry_detail_content_after','gravityflow_workflow_detail','gravityflow_approval_new_status_step','gravityflow_above_approval_buttons','gravityflow-action-buttons'],
    consumers:[src+'EntryDetailPresentationAdapter.php',src+'EntryDetailFullWidthPresentationAdapter.php',src+'EntryDetailOperationalPaint.php','assets/css/srwf-gravity-flow-entry-detail.css','assets/css/srwf-gravity-flow-entry-detail-full-width.css','assets/css/srwf-gravity-flow-entry-detail-full-width-workflow-panel.css','assets/js/srwf-gravity-flow-entry-detail.js'],
    behavior:'Actual native Detail rendered for correct entry/actor; visible usable form/actions and non-clipped required content; a zero-height wrapper alone is not proof of hidden content.', fallback:'Native presentation; a DOM node alone is not visibility proof.',
    tests:[test('wu10-entry-constrained-geometry-browser-control.mjs','Entry Detail geometry'),test('wu18-browser-tests.mjs','Authentic Entry Detail'),test('inbox2-installed-zip-browser.mjs','Native Detail navigation; visibility control needs actual host proof')],paths:['^includes/pages/class-entry-(detail|editor)\\.php$','(^|/)entry-detail[^/]*\\.(css|js)$','^assets/(css|js)/'],workflows:[wf('wu10-entry-constrained-geometry'),wf('wu18-entry-detail-runtime'),wf('wu21-repro-evidence-lab')]},
  {id:'operator-journey',signals:['Gravity_Flow_API','Gravity_Flow_Entry_Detail','Gravity_Flow_Step_Approval','can_update','get_current_step','get_status','gravityflow_entry_detail_args','gravityflow_back_link_url_entry_detail','gravityflow_update_button_text_user_input','gravityflow_approval_new_status_step','gravityflow-action-buttons','handleApprovalStepButtonClick','maybe_display_back_link','gravityflow_approve_label_workflow_detail','gravityflow_reject_label_workflow_detail','workflow_detail_status_box_actions'],
    consumers:[src+'EntryDetailJourneyPresentationAdapter.php',src+'EntryDetailPresentationAdapter.php',src+'EntryDetailRequestReachability.php','assets/js/srwf-gravity-flow-entry-detail.js','assets/css/srwf-gravity-flow-entry-detail-journey.css'],
    behavior:'Native action ownership, confirmation, actual workflow transition and return route, including correction/terminal flows.',fallback:'Keep native action and navigation; no guessed success.',
    tests:[test('srwf-journey-production-mr2-action-state-browser.mjs','Native Approval action feedback, cancellation, duplicate-interaction control and actual result; qualify the browser and host lifecycle','Do not infer compatibility from a carrier name or form serialization; the current main oracle must be assessed against each changed host.'),test('srwf-journey-production-mr6-integrated-browser.mjs','Authentic operator journey; existing internal-symbol oracle requires scrutiny on new host'),test('srwf-terminal-management-discovery-browser.mjs','Terminal management behavior'),test('wu11-flow-dependency-contract.php','Native Approval POST and User Input preservation')],paths:['^includes/(steps|assignees)/','^includes/class-(api|common)\\.php$','^includes/pages/class-entry-(detail|editor)\\.php$','(^|/)entry-detail[^/]*\\.(css|js)$','^assets/js/'],workflows:[wf('srwf-journey-host-qualification'),wf('srwf-terminal-management-qualification'),wf('wu18-entry-detail-runtime')]},
  {id:'print-dispatch',signals:['gravityflow_print_entries','gravityflow_print_entry_footer','gravityflow_print_entry_header','gravityflow_print_styles','gravityflow_entry_detail_content_before','Gravity_Flow_Entry_Detail','Gravity_Flow_API'],
    consumers:[src+'PrintDossierPresentationAdapter.php',src+'PrintDossierRuntime.php',src+'PrintDossierValueResolver.php',src+'PrintDossierRenderer.php',src+'PrintDossierAssets.php','assets/css/srwf-gravity-flow-print-dossier.css','assets/css/srwf-gravity-flow-print-utility.css','assets/js/srwf-gravity-flow-print-utility.js'],
    behavior:'Native permission and print route, authorized entry identity, correct A4 dossier and utility without duplicate state.',fallback:'Use native print behavior if the dossier/dispatch contract is absent.',
    tests:[test('wu19-browser-tests.mjs','Authentic A4 print'),test('print-dispatch-dependency-browser-tests.mjs','Host print dispatch'),test('print-utility-ux-browser-tests.mjs','Print utility interaction'),test('blocksy-frontend-native-print-gate.mjs','Full host page print')],paths:['^includes/class-(api|common)\\.php$','^includes/pages/class-entry-detail\\.php$','(^|/)[^/]*print[^/]*\\.(php|css|js)$'],workflows:[wf('wu19-a4-print-runtime'),wf('print-utility-ux'),wf('srwf-journey-host-qualification')]},
  {id:'atomic-inbox-consumer',signals:['Gravity_Flow_API','Gravity_Flow_Inbox','get_inbox_entries','get_inbox_tasks','get_table_header_defs','Inbox_Service_Provider','TASK_MODEL','gravityflow/inbox','gravityflow-inbox'],
    consumers:[src+'Inbox2Shortcode.php','src/Elementor/Inbox2AtomicIntegration.php','src/Elementor/Inbox2AtomicWidget.php','assets/js/gpp-inbox2-atomic.js','templates/inbox2-atomic.html.twig','assets/css/gpp-inbox2.css'],
    behavior:'Atomic consumer preserves native authorized list, cells, identity, lifecycle and actual Detail navigation.',fallback:'No admission of unqualified private model or stale copied data.',
    tests:[test('p1c-atomic-runtime.mjs','Existing standard P1-C authentic consumer; no execution authorization implied'),test('inbox2-installed-zip-browser.mjs','Shared Inbox2 backend/list/authorization contract')],paths:['^includes/(inbox|blocks|assignees)/','^includes/class-api\\.php$','^includes/pages/class-(inbox|entry-detail)\\.php$','^assets/(css|js)/'],workflows:[wf('p1c-atomic-qualification'),wf('wu21-repro-evidence-lab')]},
  {id:'binding-readiness',signals:['Gravity_Flow_API','get_current_step','get_status','workflow_step','workflow_status','gravity_flow.inbox','gravity_flow.entry_detail','gravity_flow.state','gravityflow/inbox','gravityflow/status'],
    consumers:[src+'BoundHostValueReader.php',src+'InboxRuntimeReadinessService.php',src+'EntryDetailRuntimeReadinessService.php','src/GravityForms/InboxSetupService.php','src/GravityForms/EntryDetailSetupService.php','src/GravityForms/OperationsSetupService.php','profiles/srwf/operations/operations-package-v1.json'],
    behavior:'Stable host capabilities and per-request authorization, binding identity and retained readiness across unrelated changes.',fallback:'Do not publish unsupported availability or duplicate workflow truth.',
    tests:[test('gpp18-connected-admin-browser.mjs','Connected Inbox/Print setup and retained readiness'),test('wu18-runtime-tests.php','Actual Entry Detail runtime and setup contract')],paths:['^includes/class-(api|common)\\.php$','^includes/pages/class-(inbox|entry-detail)\\.php$','^includes/blocks/'],workflows:[wf('wu21-repro-evidence-lab'),wf('wu18-entry-detail-runtime')]}
);
// A change to native display hooks can affect both Inbox2 consumers even if
// the private Task Model class or API symbol itself is unchanged.
const inboxValueSeams = ['gravityflow_columns_inbox_table', 'gravityflow_inbox_field_value', 'gravityflow_entry_url_inbox_table', 'gravityflow_entry_link_inbox_table'];
for (const id of ['inbox-task-model', 'native-inbox-composition', 'atomic-inbox-consumer']) {
  const contract = byId(id);
  for (const seam of inboxValueSeams) if (!contract.signals.includes(seam)) contract.signals.push(seam);
}
byId('inbox-task-model').tests.push(test('inbox-table-header-browser.mjs',
  'Complementary native rendered cell text, search, pager and entry-link witness',
  'Existing native browser control observes a scoped row; it does not yet replace all-cell Inbox2 Task Model or Atomic parity.'));
byId('native-inbox-composition').consumers.push(src+'InboxPresentationModel.php');
byId('entry-detail-layout').consumers.push(src+'EntryDetailPresentationModel.php',src+'EntryDetailVisualVariant.php');
byId('entry-timeline').consumers.push(src+'PersianDateFormatter.php');
byId('print-dispatch').consumers.push(src+'PrintDossierDecisionTrace.php',src+'PrintDossierPresentationModel.php');
byId('binding-readiness').consumers.push(src+'OperationsBindingManagementPolicy.php',src+'InboxRuntimeEvidence.php',src+'EntryDetailRuntimeEvidence.php','src/Bootstrap.php','src/Core/Diagnostics/RuntimeDecisionTrace.php','src/Core/Portable/EnvironmentBindingSet.php','src/Core/Portable/VisualProfilePackage.php','src/Core/Portable/VisualProfilePackageV11.php','src/GravityForms/BindingHealthService.php','src/GravityForms/EntryDetailMappingService.php','src/GravityForms/BindingBatchRepairService.php','src/GravityForms/BindingRepairService.php','src/GravityForms/AddOn.php');
byId('entry-detail-layout').consumers.push('src/GravityForms/EntryDetailVisualVariantService.php','src/GravityForms/EntryDetailVisualVariantSettingsController.php');
// Known path relations and literal occurrences are review hints, not a call graph.
const sharedPath=/^(?:autoloader\.php|gravityflow\.php|class-gravity-flow\.php|includes\/class-common\.php|includes\/(?:ajax|config|locking)\/|vendor\/)/i;
const signals = [...new Set(contracts.flatMap(c => c.signals))].sort();
const scope = 'GRAVITY_FLOW_CHANGE_IMPACT_REVIEW';
const limitation = 'Literal and path hints only; no transitive dependency, behavioral or publisher-authenticity proof. Existing tests may be pinned or have oracle gaps. Never skip mandatory qualification or trigger a workflow from this report.';
const norm = s => s.trim().toLowerCase();
function impact(input) {
  const unique = [...new Set(input.map(norm))];
  assert.ok(unique.length && unique.every(Boolean), 'Supply nonempty changed seam names.');
  const matches = unique.map(signal => ({signal, contracts: contracts.filter(c => c.signals.some(s => norm(s) === signal)).map(c => c.id)}));
  const unknown = matches.filter(m => !m.contracts.length).map(m => m.signal);
  const selected = new Set(matches.flatMap(m => m.contracts));
  return {status:'REVIEW_REQUIRED', scope, qualification:'NOT_RUN', matches, unknown, candidate_contracts:contracts.filter(c => unknown.length || selected.has(c.id)), review_scope:'ALL_RELEVANT_CONTRACTS_NO_SAFE_SKIP', limitation};
}
const textExt = new Set(['.php','.js','.mjs','.css','.twig','.json','.html','.scss']);
const escapeRx = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function literalRx(values) {return new RegExp('(?:^|[^A-Za-z0-9_])(?:'+values.map(escapeRx).join('|')+')(?![A-Za-z0-9_])','i');}
function inventory(root) {
  const required = ['src','assets','templates','profiles'];
  assert.ok(fs.statSync(path.join(root,'AGENTS.md')).isFile(), 'Expected GPP repository root');
  const files = ['gravity-presentation-profiles.php'];
  const skipped = [], outsideExtensions = [];
  function walk(rel) {
    const dir = path.join(root,rel); assert.ok(fs.lstatSync(dir).isDirectory(), 'Expected directory: '+rel);
    for (const e of fs.readdirSync(dir,{withFileTypes:true})) {
      const p = rel+'/'+e.name;
      if(e.isDirectory()) walk(p); else if(e.isFile() && textExt.has(path.extname(p).toLowerCase())) files.push(p);
      else if(!e.isFile()) skipped.push(p); else outsideExtensions.push(p);
    }
  }
  required.forEach(walk);
  const candidates=[], unmapped=[], unreviewed=[], sourceHashes=[];
  const explicit=new Set(contracts.flatMap(c=>c.consumers));
  for(const file of files.sort()) {
    const loc=path.join(root,file); if(!fs.lstatSync(loc).isFile()){skipped.push(file);continue;}
    const bytes=fs.readFileSync(loc); sourceHashes.push([file,createHash('sha256').update(bytes).digest('hex')]);
    let body; try{body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{skipped.push(file);continue;}
    const ids=contracts.filter(c=>c.consumers.includes(file)||literalRx(c.signals).test(body)).map(c=>c.id);
    const cue=/gravity[_-]?flow|\bag-grid\b|\bag-root\b/i.test(file+'\n'+body);
    if(cue||explicit.has(file)||ids.length){candidates.push({file,contracts:ids,explicit:explicit.has(file),direct_host_cue:cue}); if(!ids.length)unmapped.push(file); if(!explicit.has(file))unreviewed.push(file);}
  }
  const refs=[...new Set(contracts.flatMap(c=>[...c.consumers,...c.tests.map(t=>t.file),...c.workflows]))].sort();
  const missing_refs=refs.filter(p=>!fs.existsSync(path.join(root,p))||!fs.lstatSync(path.join(root,p)).isFile());
  return {status:'REVIEW_REQUIRED', scope:'LEXICAL_PRODUCTION_INVENTORY_NOT_CALL_GRAPH', scanned:sourceHashes.length, source_fingerprint:createHash('sha256').update(JSON.stringify(sourceHashes)).digest('hex'), candidates, unmapped, unreviewed, unscanned:skipped.sort(), outside_extensions:outsideExtensions.sort(), missing_refs, limitation:'Includes direct lexical candidates and named indirect consumers; generic/dynamic calls and transitive dependencies require review. Reference existence does not prove execution.'};
}
const scriptDir=path.dirname(fileURLToPath(import.meta.url));
function comparePackages(before,after,repo) {
  const python=process.env.GPP_IMPACT_PYTHON||(process.platform==='win32'?'python':'python3');
  const result=spawnSync(python,[path.join(scriptDir,'gravity-flow-package-diff.py'),path.resolve(before),path.resolve(after)],{input:JSON.stringify(signals),encoding:'utf8',maxBuffer:32*1024*1024,timeout:120000,windowsHide:true});
  if(result.error||result.status!==0)throw new Error(result.error?.message||result.stderr.trim()||'Package reader failed');
  const delta=JSON.parse(result.stdout);
  const selected=new Set(), unknown=[];
  for(const change of delta.changes){
    const bySignal=contracts.filter(c=>c.signals.some(s=>change.signals_present.includes(norm(s)))).map(c=>c.id);
    const broad=sharedPath.test(change.path);
    const byPath=contracts.filter(c=>c.paths.some(p=>new RegExp(p,'i').test(change.path))).map(c=>c.id);
    change.signal_contracts=bySignal; change.path_contracts=byPath; change.shared_path=broad;
    for(const id of [...bySignal,...byPath])selected.add(id);
    if(!bySignal.length&&!byPath.length&&!broad)unknown.push(change.path);
  }
  const summary={added:0,removed:0,modified:0}; for(const change of delta.changes)summary[change.kind]++;
  const actualRoot=repo||(fs.existsSync(path.join(scriptDir,'..','AGENTS.md'))?path.join(scriptDir,'..'):null);
  const coverage=actualRoot?inventory(actualRoot):{status:'NOT_RUN',reason:'No GPP checkout provided; use --repo <checkout>.'};
  const testPlan=new Map();
  for(const c of delta.changes.length?contracts:[])for(const t of c.tests){
    if(!testPlan.has(t.file))testPlan.set(t.file,{file:t.file,contracts:[],checks:[],limitations:[],status:'NOT_RUN',priority:'REVIEW_SCOPE'});
    const item=testPlan.get(t.file);item.contracts.push(c.id);item.checks.push(...t.checks);if(t.limitation)item.limitations.push(t.limitation);if(selected.has(c.id))item.priority='DIRECT_HINT';
  }
  return {status:'REVIEW_REQUIRED',scope,qualification:'NOT_RUN',before:delta.before,after:delta.after,change_summary:summary,changed_files:delta.changes,unmapped_changes:unknown,prioritized_contracts:contracts.filter(c=>selected.has(c.id)),candidate_contracts:delta.changes.length?contracts:[],test_plan:[...testPlan.values()].sort((a,b)=>a.file<b.file?-1:a.file>b.file?1:0),coverage,review_scope:delta.changes.length?'ALL_RELEVANT_CONTRACTS_NO_SAFE_SKIP':'NO_FILE_CONTENT_DELTA_NOT_COMPATIBILITY_PROOF',limitation};
}
function selfTest(){
  assert.equal(new Set(contracts.map(c=>c.id)).size,contracts.length);
  assert.ok(impact(['get_inbox_entries']).candidate_contracts.some(c=>c.id==='inbox-membership'));
  for(const id of ['inbox-membership','inbox-task-model','entry-state-and-permission','entry-timeline','operator-journey','print-dispatch','atomic-inbox-consumer','binding-readiness'])assert.ok(impact(['Gravity_Flow_API']).candidate_contracts.some(c=>c.id===id));
  assert.equal(impact([' get_status ','GET_STATUS']).matches.length,1);
  assert.equal(impact(['unknown']).candidate_contracts.length,contracts.length);
  assert.throws(()=>impact([])); assert.throws(()=>impact([' ']));
  console.log('PASS: manual impact, shared dependencies, normalization, unknown and invalid input');
}
function main(args){
  if(args.length===1&&args[0]==='--self-test')return selfTest();
  if(args.length===1&&args[0]==='--list')return console.log(JSON.stringify({scope,qualification:'NOT_RUN',contracts},null,2));
  if(args.length===2&&args[0]==='--inventory')return console.log(JSON.stringify(inventory(path.resolve(args[1])),null,2));
  if(args[0]==='--compare'&&(args.length===3||(args.length===5&&args[3]==='--repo')))return console.log(JSON.stringify(comparePackages(args[1],args[2],args[4]),null,2));
  if(!args.length||args.some(s=>!s.trim()||s.startsWith('--')))throw new Error('Usage: node scripts/gravity-flow-impact.mjs --list | --self-test | --inventory <GPP checkout> | --compare <old.zip> <new.zip> [--repo <GPP checkout>] | <changed-seam> [changed-seam ...]');
  console.log(JSON.stringify(impact(args),null,2));
}
try{main(process.argv.slice(2));}catch(error){console.error(error.message);process.exitCode=2;}
