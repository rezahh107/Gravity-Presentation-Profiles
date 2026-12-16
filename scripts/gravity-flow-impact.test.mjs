import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gpp-impact-'));
after(()=>fs.rmSync(dir,{recursive:true,force:true}));
const cli=fileURLToPath(new URL('./gravity-flow-impact.mjs',import.meta.url));
const python=process.env.GPP_IMPACT_PYTHON||(process.platform==='win32'?'python':'python3');
function run(args){return spawnSync(process.execPath,[cli,...args],{encoding:'utf8',maxBuffer:32*1024*1024});}
function json(args){const r=run(args);assert.equal(r.status,0,r.stderr);assert.equal(r.stderr,'');return JSON.parse(r.stdout);}
function zip(name,entries){
  const target=path.join(dir,name+'.zip');
  const make=spawnSync(python,['-c',`import json,sys,zipfile,stat
with zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED) as z:
 for name,value in json.load(sys.stdin):
  if value is None:
   i=zipfile.ZipInfo(name);i.create_system=3;i.external_attr=(stat.S_IFLNK|0o777)<<16;z.writestr(i,'../outside')
  else: z.writestr(name,bytes.fromhex(value))
`,target],{input:JSON.stringify(entries.map(([n,v])=>[n,v===null?null:Buffer.from(v).toString('hex')])),encoding:'utf8'});
  assert.equal(make.status,0,make.stderr);return target;
}
const header=v=>['gravityflow/gravityflow.php','<?php\n/*\nPlugin Name: Test Gravity Flow\nVersion: '+v+'\n*/\n'];
const api=(text)=>['gravityflow/includes/class-api.php',text];
const old=zip('old',[header('3.1.0'),api('function get_inbox_entries() { return 1; }'),['gravityflow/css/entry-detail.css','.a { display: block; }'],['gravityflow/js/old.js','handleApprovalStepButtonClick();'],['gravityflow/stable.txt','same']]);
const next=zip('new',[header('3.1.1'),api('function get_inbox_entries() { return 2; }'),['gravityflow/css/entry-detail.css','.a { display: none; }'],['gravityflow/stable.txt','same'],['gravityflow/unknown.bin',Buffer.from([0,255,1])]]);
const report=json(['--compare',old,next]);
const catalog=json(['--list']).contracts;
const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const changed=p=>report.changed_files.find(f=>f.path===p);

test('actual CLI compares exact file identities, additions, removals and modifications',()=>{
  assert.deepEqual(report.change_summary,{added:1,removed:1,modified:3});
  assert.equal(report.before.version_header,'3.1.0');assert.equal(report.after.version_header,'3.1.1');
  assert.equal(report.before.archive_sha256,sha(old));assert.equal(report.after.archive_sha256,sha(next));
  assert.equal(report.before.file_count,5);assert.equal(report.after.file_count,5);
  assert.equal(changed('stable.txt'),undefined);assert.equal(changed('unknown.bin').kind,'added');
  assert.equal(changed('js/old.js').kind,'removed');assert.equal(report.status,'REVIEW_REQUIRED');
});
test('changed function body with unchanged literal count remains a candidate',()=>{
  const a=changed('includes/class-api.php');assert.ok(a.signal_contracts.includes('inbox-membership'));
  assert.ok(a.signals_present.includes('get_inbox_entries'));assert.equal(a.signal_count_changes.get_inbox_entries,undefined);
});
test('CSS-only change selects Detail layout even without named hook',()=>{
  assert.ok(changed('css/entry-detail.css').path_contracts.includes('entry-detail-layout'));
});
test('removed signal and unknown binary retain broad review, no automatic qualification',()=>{
  assert.deepEqual(changed('js/old.js').signal_count_changes.handleapprovalstepbuttonclick,[1,0]);
  assert.ok(changed('js/old.js').signal_contracts.includes('operator-journey'));
  assert.ok(report.unmapped_changes.includes('unknown.bin'));
  assert.equal(changed('unknown.bin').after.text_scanned,false);
  assert.equal(report.candidate_contracts.length,catalog.length);assert.equal(report.qualification,'NOT_RUN');
  assert.ok(report.test_plan.every(t=>t.status==='NOT_RUN'));
  assert.equal(new Set(report.test_plan.map(t=>t.file)).size,report.test_plan.length);
  assert.ok(report.test_plan.some(t=>t.file.endsWith('wu19-browser-tests.mjs')));
});
test('deterministic, read-only rerun and no upstream source text in report',()=>{
  const again=json(['--compare',old,next]);assert.deepEqual(again,report);
  assert.equal(sha(old),report.before.archive_sha256);assert.equal(sha(next),report.after.archive_sha256);
  assert.ok(!JSON.stringify(report).includes('return 2;'));
});
test('same bytes versus same header version with different bytes',()=>{
  const same=json(['--compare',old,old]);assert.equal(same.changed_files.length,0);assert.equal(same.qualification,'NOT_RUN');
  const altered=zip('same-version',[header('3.1.0'),api('function get_inbox_entries() { return 9; }'),['gravityflow/css/entry-detail.css','.a { display: block; }'],['gravityflow/js/old.js','handleApprovalStepButtonClick();'],['gravityflow/stable.txt','same']]);
  const delta=json(['--compare',old,altered]);assert.equal(delta.before.version_header,delta.after.version_header);assert.equal(delta.change_summary.modified,1);assert.notEqual(delta.before.archive_sha256,delta.after.archive_sha256);
});
test('manual mode preserved, unknown signal widens rather than excludes',()=>{
  const a=json(['get_inbox_entries']);assert.ok(a.candidate_contracts.some(c=>c.id==='inbox-membership'));
  const b=json(['get_inbox_entries','future_unmapped_seam']);assert.equal(b.candidate_contracts.length,catalog.length);assert.deepEqual(b.unknown,['future_unmapped_seam']);
});
test('invalid archives and unsafe members fail with no JSON success',()=>{
  const bad=[zip('traversal',[header('3.1.0'),api('api'),['gravityflow/../outside','bad']]),zip('duplicate',[header('3.1.0'),api('api'),api('again')]),zip('symlink',[header('3.1.0'),api('api'),['gravityflow/link',null]]),zip('wrong-root',[['other/gravityflow.php','Version: 1.0'],['other/includes/class-api.php','api']]),zip('missing-header',[api('api')])];
  const corrupt=path.join(dir,'invalid.zip');fs.writeFileSync(corrupt,'not a zip');bad.push(corrupt,path.join(dir,'missing.zip'));
  for(const filename of bad){const r=run(['--compare',old,filename]);assert.equal(r.status,2,filename);assert.equal(r.stdout,'');assert.match(r.stderr,/failed/i);}
  assert.equal(run(['--compare',old]).status,2);
});
test('inventory exposes new unmapped/lexical consumers and missing mapped test refs',()=>{
  const repo=path.join(dir,'repo');fs.mkdirSync(repo);
  for(const name of ['src','assets','templates','profiles'])fs.mkdirSync(path.join(repo,name));
  const write=(p,s)=>{const f=path.join(repo,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,s);};
  write('AGENTS.md','GPP fixture');write('gravity-presentation-profiles.php','<?php');
  for(const p of new Set(catalog.flatMap(c=>[...c.consumers,...c.tests.map(t=>t.file),...c.workflows])))write(p,'fixture');
  write('src/NewFlowConsumer.php','<?php gravityflow_future_unmapped_hook();');
  write('src/NewKnownConsumer.php','<?php Gravity_Flow_API::get_inbox_entries();');
  write('assets/bad.js',Buffer.from([0xff]));write('assets/font.woff',Buffer.from([0,2]));
  const missing='tests/repro-evidence-lab/wu19-browser-tests.mjs';fs.unlinkSync(path.join(repo,missing));
  const a=json(['--inventory',repo]);assert.ok(a.unmapped.includes('src/NewFlowConsumer.php'));
  assert.ok(a.unreviewed.includes('src/NewKnownConsumer.php'));assert.ok(a.candidates.find(c=>c.file==='src/NewKnownConsumer.php').contracts.includes('inbox-membership'));
  assert.ok(a.unscanned.includes('assets/bad.js'));assert.ok(a.outside_extensions.includes('assets/font.woff'));assert.deepEqual(a.missing_refs,[missing]);
  const b=json(['--compare',old,next,'--repo',repo]);assert.deepEqual(a,b.coverage);assert.equal(b.qualification,'NOT_RUN');
  write('src/NewFlowConsumer.php','<?php gravityflow_another_hook();');assert.notEqual(json(['--inventory',repo]).source_fingerprint,a.source_fingerprint);
});

test('Approval action-region drift points to MR2 as well as native journey and Detail',()=>{
  const delta=json(['gravityflow-action-buttons']);
  assert.ok(delta.matches[0].contracts.includes('operator-journey'));
  assert.ok(delta.matches[0].contracts.includes('entry-detail-layout'));
  const journey=delta.candidate_contracts.find(c=>c.id==='operator-journey');
  assert.ok(journey.tests.some(t=>t.file.endsWith('srwf-journey-production-mr2-action-state-browser.mjs')));
  const old=zip('action-region-old',[header('3.1.0'),api('api'),['gravityflow/approval.html','<div class="gravityflow-action-buttons">a</div>']]);
  const next=zip('action-region-new',[header('3.1.0'),api('api'),['gravityflow/approval.html','<div class="gravityflow-action-buttons">b</div>']]);
  const report=json(['--compare',old,next]);
  const row=report.test_plan.find(t=>t.file.endsWith('srwf-journey-production-mr2-action-state-browser.mjs'));
  assert.equal(row.priority,'DIRECT_HINT');assert.equal(row.status,'NOT_RUN');
  assert.equal(report.qualification,'NOT_RUN');
  assert.equal(report.candidate_contracts.length,catalog.length);
});

test('native Inbox value and entry-link hooks prioritize Shortcode, Atomic and native browser consumers',()=>{
  const seams=['gravityflow_columns_inbox_table','gravityflow_inbox_field_value','gravityflow_entry_url_inbox_table','gravityflow_entry_link_inbox_table'];
  for(const seam of seams){
    const manual=json([seam]);
    assert.deepEqual(manual.unknown,[]);
    for(const id of ['inbox-task-model','native-inbox-composition','atomic-inbox-consumer'])
      assert.ok(manual.matches[0].contracts.includes(id),seam+' '+id);
  }
  const old=zip('native-cell-old',[header('3.1.0'),api('api'),['gravityflow/isolated.php','apply_filters("gravityflow_entry_url_inbox_table", $url);']]);
  const next=zip('native-cell-new',[header('3.1.0'),api('api'),['gravityflow/isolated.php','apply_filters("gravityflow_entry_url_inbox_table", $other_url);']]);
  const report=json(['--compare',old,next]);
  for(const file of ['inbox2-installed-zip-browser.mjs','p1c-atomic-runtime.mjs','inbox-table-header-browser.mjs']){
    const row=report.test_plan.find(t=>t.file.endsWith('/'+file));
    assert.equal(row?.priority,'DIRECT_HINT',file);
    assert.equal(row?.status,'NOT_RUN',file);
  }
  assert.equal(report.qualification,'NOT_RUN');
  assert.equal(report.candidate_contracts.length,catalog.length);
});
