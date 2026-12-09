import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const artifactDir = process.env.WU21_ARTIFACT_DIR;
if (!artifactDir) throw new Error('WU21_ARTIFACT_DIR is required.');
const file = path.join(artifactDir, 'gpp-support-bundle-stale.json');
if (!fs.existsSync(file)) throw new Error('Downloaded GPP support bundle artifact is missing.');

const raw = fs.readFileSync(file, 'utf8');
const bundle = JSON.parse(raw);
if (bundle.schema_version !== '1.1.0' || bundle.bundle_type !== 'gpp.support_bundle') throw new Error('Support bundle schema/type mismatch.');
if (!bundle.observed || !bundle.observed.binding_health || !bundle.observed.diagnostics || !bundle.observed.entry_detail_setup) throw new Error('Support bundle observed facts are incomplete.');
if (bundle.observed.entry_detail_setup.attempted !== false) throw new Error('Support bundle must report that no explicit Entry Detail setup was attempted in the WU21 diagnostics fixture.');
if (!Array.isArray(bundle.unknown_or_unproven) || typeof bundle.privacy_boundary !== 'object') throw new Error('Support bundle fact/proof boundary is missing.');

// Native-First Inbox keeps the shared diagnostics stage vocabulary stable for
// historical consumers, but its production path no longer evaluates semantic
// binding readiness or a GPP-owned row/cell presentation output. Requiring
// those retired stages would force diagnostics to fabricate decisions that the
// production adapter no longer makes. Validate the actual current decision
// path instead: one successful profile-resolution event and no retired Card
// Mode ownership stages.
const inbox = bundle.observed.diagnostics.recent_success?.['gravity_flow.inbox'];
if (!inbox) throw new Error('Support bundle does not contain successful Inbox runtime decision evidence.');
const stages = (inbox.events || []).map(event => event.stage);
if (stages.length !== 1 || stages[0] !== 'INBOX_PROFILE_RESOLUTION') {
  throw new Error(`Inbox trace is not the Native-First decision path: ${JSON.stringify(stages)}`);
}
const retiredOwnershipStages = stages.filter(stage => ['INBOX_BINDING_READINESS', 'INBOX_PRESENTATION_OUTPUT'].includes(stage));
if (retiredOwnershipStages.length !== 0) {
  throw new Error(`Retired Card Mode diagnostics ownership leaked into Native-First Inbox: ${JSON.stringify(retiredOwnershipStages)}`);
}
if (inbox.events[0]?.result !== 'PASS') throw new Error(`Native-First Inbox profile resolution did not succeed: ${inbox.events[0]?.result ?? 'missing'}`);

let previousSeq = 0;
for (const event of inbox.events || []) {
  if (!Number.isInteger(event.seq) || event.seq <= previousSeq) throw new Error('Runtime trace sequence is not ordered.');
  previousSeq = event.seq;
  if (!['PASS', 'SKIP', 'FAIL', 'NOT_APPLICABLE'].includes(event.result)) throw new Error(`Unknown shared runtime result: ${event.result}`);
}

const forbiddenPatterns = [
  /PASSWORD=/i,
  /Authorization:/i,
  /Bearer\s+[A-Za-z0-9._~-]+/i,
  /private-passport\.jpg/i,
  /secret-document\.pdf/i,
  /WU21 Beta Student/i,
  /SYN-B-[A-Za-z0-9-]*/i,
  /\/home\/runner\//i,
  /wp-content\/uploads\//i,
];
for (const pattern of forbiddenPatterns) {
  if (pattern.test(raw)) throw new Error(`Support bundle failed privacy falsification: ${pattern}`);
}

// This validator concerns the specifically constructed stale-form fixture,
 // not all installations. Obtain its identity from the separate browser UI
 // observation, not from the support bundle being validated.
const diagnosticsResultsFile = path.join(artifactDir, 'diagnostics-admin-browser-results.json');
if (!fs.existsSync(diagnosticsResultsFile)) throw new Error('Durable diagnostics evidence inputs are missing.');
const diagnosticsAdmin = JSON.parse(fs.readFileSync(diagnosticsResultsFile, 'utf8'));
const staleWitness = diagnosticsAdmin.results?.find(result => result.id === 'GPP-DIAG-ADMIN-001' && result.status === 'PASS');
if (!staleWitness) throw new Error('Independent stale-form UI observation missing.');
const staleFormId = staleWitness.details?.form_id;

function assertStaleFixture(bundle, formId) {
  if (!Number.isInteger(Number(formId)) || Number(formId) <= 0) throw new Error('Independent stale-form identity unavailable.');
  const contexts = bundle.observed?.binding_health?.contexts;
  if (!Array.isArray(contexts)) throw new Error('Binding health contexts missing.');
  const matching = contexts.filter(context => Number(context.form_id) === Number(formId));
  if (matching.length !== 1) throw new Error('Expected stale fixture context missing or ambiguous.');
  const facts = matching[0].facts;
  if (!Array.isArray(facts)) throw new Error('Expected stale fixture facts missing.');
  const matchingFacts = facts.filter(fact => fact.semantic_slot_key === 'student.national_id');
  const fact = matchingFacts[0];
  if (matchingFacts.length !== 1 || fact.status !== 'stale_source_missing' || Number(fact.source?.field_id) !== 11) {
    throw new Error('Expected removed-field binding health does not match the stale fixture.');
  }
  const claim = fact.runtime_claims?.find(c=>c.claim==='availability');
  if (claim?.evidence_state!=='PROVEN' || claim.evidence_scope!=='active_artifact_reference_only'
      || claim.inbox_reference_state!=='matches_active_artifact') {
    throw new Error('Historical exact reference must be distinguished from the observed missing source.');
  }
}

function assertTraceConsistency(trace) {
  if (!Array.isArray(trace?.events)) throw new Error('Trace events unavailable.');
  const results = trace.events.map(event => event.result);
  if (results.some(result => !['PASS','SKIP','FAIL','NOT_APPLICABLE'].includes(result))) throw new Error('Unknown trace event result.');
  const expected = results.includes('FAIL') ? 'FAIL' : results.includes('SKIP') ? 'DEGRADED' : results.includes('PASS') ? 'PASS' : 'NOT_APPLICABLE';
  if (trace.status !== expected) throw new Error('Overall trace status contradicts recorded events.');
}

function assertRejected(check, value, message) {
  let rejected = false;
  try { check(value); } catch { rejected = true; }
  if (!rejected) throw new Error(message);
}

assertStaleFixture(bundle, staleFormId);
for (const trace of Object.values(bundle.observed.diagnostics.recent_success || {})) assertTraceConsistency(trace);
for (const trace of bundle.observed.diagnostics.recent_incidents || []) assertTraceConsistency(trace);

// Falsification controls: retain the valid original, mutate only copies.
const omitted = JSON.parse(JSON.stringify(bundle));
omitted.observed.binding_health.contexts = [];
assertRejected(value => assertStaleFixture(value, staleFormId), omitted, 'Omitted expected context was accepted.');
const wrongHealth = JSON.parse(JSON.stringify(bundle));
const staleContext = wrongHealth.observed.binding_health.contexts.find(context => Number(context.form_id) === Number(staleFormId));
staleContext.facts.find(fact => fact.semantic_slot_key === 'student.national_id').status = 'healthy';
assertRejected(value => assertStaleFixture(value, staleFormId), wrongHealth, 'Incorrect stale health was accepted.');
const falseScope = JSON.parse(JSON.stringify(bundle));
const staleClaim = falseScope.observed.binding_health.contexts.find(context => Number(context.form_id) === Number(staleFormId))
  .facts.find(fact => fact.semantic_slot_key === 'student.national_id').runtime_claims.find(c=>c.claim==='availability');
staleClaim.evidence_scope = 'live_readiness';
assertRejected(value => assertStaleFixture(value, staleFormId), falseScope, 'Fabricated live-readiness scope was accepted.');
staleClaim.evidence_scope = 'active_artifact_reference_only';
staleClaim.inbox_reference_state = 'no_matching_reference';
assertRejected(value => assertStaleFixture(value, staleFormId), falseScope, 'Incorrect reference state was accepted.');
assertRejected(assertTraceConsistency, { status: 'FAIL', events: inbox.events }, 'Contradictory trace status was accepted.');

const validation = {
  schema_version: bundle.schema_version,
  bundle_type: bundle.bundle_type,
  sha256: crypto.createHash('sha256').update(raw).digest('hex'),
  size_bytes: Buffer.byteLength(raw),
  binding_health_present: true,
  runtime_diagnostics_present: true,
  entry_detail_setup_present: true,
  entry_detail_setup_attempted: bundle.observed.entry_detail_setup.attempted,
  inbox_stages: stages,
  native_first_retired_ownership_stages_absent: true,
  privacy_falsification: 'PASS',
};

fs.writeFileSync(
  path.join(artifactDir, 'gpp-support-bundle-validation.json'),
  JSON.stringify(validation, null, 2) + '\n'
);

const browserResultsFile = path.join(artifactDir, 'browser-results.json');
if (!fs.existsSync(browserResultsFile)) {
  throw new Error('Durable browser evidence input is missing.');
}
const browserResults = JSON.parse(fs.readFileSync(browserResultsFile, 'utf8'));
browserResults.diagnostics_admin = diagnosticsAdmin;
browserResults.support_bundle_validation = validation;
browserResults.support_bundle = bundle;
fs.writeFileSync(browserResultsFile, JSON.stringify(browserResults, null, 2) + '\n');

console.log('GPP_SUPPORT_BUNDLE_VALIDATION_PASS');
