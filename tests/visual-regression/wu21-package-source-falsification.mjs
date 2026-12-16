import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root=path.resolve('tests/fixtures/wu21-packages');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
const expected={
  gravityforms:{version:'3.1.1.1',filename:'gravityforms-3.1.1.1-owner-supplied-source-package.zip',classification:'OWNER_SUPPLIED_SOURCE_PACKAGE',size_bytes:5300290,sha256:'542f56ae0747f3661d1474996527298027db3fb8ed3e6469a6391aaabf61069b'},
  gravityflow:{version:'3.1.0',filename:'gravityflow-3.1.0-owner-supplied-source-package.zip',classification:'OWNER_SUPPLIED_SOURCE_PACKAGE',size_bytes:2603034,sha256:'ac0573b75831380417a21a455176e25eb746d718bbbd0bb70d6da6f48cba5404'},
  elementor:{version:'4.3.1',filename:'elementor-4.3.1-owner-supplied-source-package.zip',classification:'OWNER_SUPPLIED_SOURCE_PACKAGE',size_bytes:23188841,sha256:'9e947ce507a6c76d22ec7c710da96b65ecc7da18703dc662a6940f5443491c8d'},
  'elementor-pro':{version:'4.3.0',filename:'elementor-pro-4.3.0-owner-supplied-modified-package.zip',classification:'OWNER_SUPPLIED_MODIFIED_PACKAGE',size_bytes:3446055,sha256:'4745d1688b8533aed8d4bfadbfa03f5ab007bbdfc6cfe705a01a48fbdf82bbe0'},
};

assert.equal(manifest.schema_version,'1.0.0');
assert.deepEqual(manifest.packages.map(p=>p.id),Object.keys(expected));

for(const pkg of manifest.packages){
  assert.deepEqual(
    {version:pkg.version,filename:pkg.filename,classification:pkg.classification,size_bytes:pkg.size_bytes,sha256:pkg.sha256},
    expected[pkg.id],
    `manifest identity drift for ${pkg.id}`
  );
  const file=path.join(root,pkg.filename);
  if (pkg.id !== 'elementor') {
    assert.throws(()=>fs.lstatSync(file),{code:'ENOENT'},`quarantined bytes must be absent: ${pkg.id}`);
    continue;
  }
  assert.equal(fs.statSync(file).size,pkg.size_bytes,`size mismatch for ${pkg.id}`);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),pkg.sha256,`SHA-256 mismatch for ${pkg.id}`);
}

const verify=(dir,mode='--identity-only')=>spawnSync('php',['tests/repro-evidence-lab/verify-wu21-package-fixtures.php',dir,mode],{encoding:'utf8'});
const metadata=verify(root);
assert.equal(metadata.status,0,'historical identities and remaining fixture bytes must validate');
assert.match(metadata.stdout,/WU21_PACKAGE_METADATA_PASS packages=4 verified_present=1 quarantined_absent=3/);
// Negative controls for the currently pinned, known-altered fixture bytes.
// Update these controls alongside legitimate replacement fixtures, not to
// admit the quarantined inputs.
for (const mode of ['--runtime=gravityforms,gravityflow','--runtime=gravityforms','--runtime=gravityflow','--runtime=elementor,elementor-pro']) {
    const result=verify(root,mode);
    assert.equal(result.status,1,'known altered selected runtime inputs must be rejected');
    assert.match(result.stderr,/runtime quarantine/);
}
for (const mode of ['--runtime=','--runtime=unknown','--runtime=gravityforms,gravityforms','--unknown']) {
    assert.equal(verify(root,mode).status,1,'invalid selection must fail closed');
}

const workflow=fs.readFileSync('.github/workflows/wu21-repro-evidence-lab.yml','utf8');
assert.doesNotMatch(workflow,/drive\.google\.com|drive\.usercontent\.google\.com/,'legacy WU21 consumer must not gain an unvalidated direct acquisition path');
assert.match(workflow,/WU21_PACKAGE_FIXTURE_DIR: tests\/fixtures\/wu21-packages/);
for(const spec of Object.values(expected)) {
  assert.ok(workflow.includes(spec.filename),`workflow does not consume ${spec.filename}`);
}
assert.doesNotMatch(workflow,/download if missing|package fallback/i,'workflow must not declare a package network fallback');

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wu21-package-falsification-'));
const payload=Buffer.from('fixture-bytes');
const sha=crypto.createHash('sha256').update(payload).digest('hex');
const synthetic={schema_version:'1.0.0',packages:[
  {id:'gravityforms',version:'1',filename:'a.zip',classification:'TEST',size_bytes:payload.length,sha256:sha},
  {id:'gravityflow',version:'1',filename:'b.zip',classification:'TEST',size_bytes:payload.length,sha256:sha},
  {id:'elementor',version:'1',filename:'c.zip',classification:'TEST',size_bytes:payload.length,sha256:sha},
  {id:'elementor-pro',version:'1',filename:'d.zip',classification:'TEST',size_bytes:payload.length,sha256:sha},
]};
fs.writeFileSync(path.join(tmp,'manifest.json'),JSON.stringify(synthetic));
for(const pkg of synthetic.packages) fs.writeFileSync(path.join(tmp,pkg.filename),payload);
assert.equal(verify(tmp).status,0,'synthetic valid package set should validate');
assert.equal(verify(tmp,'--runtime=gravityforms,gravityflow').status,0,'synthetic identities pass known-alteration check, not host qualification');
fs.unlinkSync(path.join(tmp,'b.zip'));
assert.notEqual(verify(tmp).status,0,'missing package must fail closed');
fs.writeFileSync(path.join(tmp,'b.zip'),payload);
fs.writeFileSync(path.join(tmp,'c.zip'),Buffer.from('corrupt-bytes'));
assert.notEqual(verify(tmp).status,0,'corrupted package must fail closed');
fs.writeFileSync(path.join(tmp,'c.zip'),payload);
synthetic.packages[0].sha256=expected.gravityforms.sha256;
fs.writeFileSync(path.join(tmp,'manifest.json'),JSON.stringify(synthetic));
const reintroduced=verify(tmp);
assert.equal(reintroduced.status,1,'quarantined fixture path must not be reintroduced');
assert.match(reintroduced.stderr,/quarantined package gravityforms must be absent/);
fs.unlinkSync(path.join(tmp,'a.zip'));
assert.equal(verify(tmp).status,0,'absent known quarantine is recorded as metadata only');
const blocked=verify(tmp,'--runtime=gravityforms');
assert.equal(blocked.status,1,'absent quarantine cannot qualify runtime');
assert.match(blocked.stderr,/runtime quarantine/);

// Keep the previous fixture as historical metadata. The current selection is
// separately recorded and staged outside that historical fixture directory.
const selected=path.join(tmp,'selected');fs.mkdirSync(selected);
const select=(ids='gravityforms,gravityflow',dir=selected)=>spawnSync('php',['tests/repro-evidence-lab/verify-wu21-package-fixtures.php',tmp,'--selected-runtime='+ids,dir],{encoding:'utf8'});
const write=()=>fs.writeFileSync(path.join(tmp,'manifest.json'),JSON.stringify(synthetic));
assert.equal(select().status,1,'no selection must fail without historical fallback');
const selectedSpec=(id,version,filename)=>({id,version,filename,classification:'PUBLISHER_DISTRIBUTION',size_bytes:payload.length,sha256:sha,provenance_ref:'SYNTHETIC_TEST_REFERENCE_NOT_A_REAL_ADMISSION',rights_ref:'SYNTHETIC_TEST_REFERENCE_NOT_A_LICENSE'});
synthetic.selected_packages=[selectedSpec('gravityforms','3.1.3','new-gf-name.zip'),selectedSpec('gravityflow','3.1.2','new-flow-name.zip')];
for(const item of synthetic.selected_packages)fs.writeFileSync(path.join(selected,item.filename),payload);
write();
const positive=select();assert.equal(positive.status,0,positive.stderr);
assert.deepEqual(JSON.parse(positive.stdout),Object.fromEntries(synthetic.selected_packages.map(p=>[p.id,p])));
assert.equal(select('gravityforms').status,0,'GF-only selection must not require unrelated package bytes');
assert.equal(select('gravityforms,gravityforms').status,1);
assert.equal(select('unknown').status,1);
assert.equal(select('gravityforms,elementor').status,1,'unrecorded selected dependency must fail');
assert.equal(select('gravityforms',path.join(tmp,'missing')).status,1);
const [gf,flow]=synthetic.selected_packages;
fs.unlinkSync(path.join(selected,flow.filename));
assert.equal(select().status,1);assert.equal(select('gravityforms').status,0);
fs.writeFileSync(path.join(selected,flow.filename),Buffer.from('corrupt-bytes'));
assert.equal(select().status,1);
fs.writeFileSync(path.join(selected,flow.filename),payload);
const originalHash=gf.sha256;gf.sha256=expected.gravityforms.sha256;write();
assert.match(select().stderr,/quarantined regardless of name or source/);
gf.sha256=originalHash;gf.version='3.1.0';write();
assert.match(select().stderr,/compatibility minimum/);
gf.version='3.1.3';const rights=gf.rights_ref;delete gf.rights_ref;write();
assert.equal(select().status,1,'missing admission reference fails');
gf.rights_ref=rights;const filename=gf.filename;gf.filename='../outside.zip';write();
assert.equal(select().status,1);gf.filename=filename;write();
fs.unlinkSync(path.join(selected,filename));fs.symlinkSync(path.join(selected,flow.filename),path.join(selected,filename));
assert.equal(select().status,1,'symlink cannot be selected');
fs.unlinkSync(path.join(selected,filename));fs.writeFileSync(path.join(selected,filename),payload);
assert.equal(select().status,0);
console.log('GPP_SELECTED_PACKAGE_IDENTITY_FALSIFICATION_PASS explicit_selection=true historical_no_fallback=true renamed_new_versions=true separate_stage=true missing_corrupt_quarantine_floor_rights_symlink_rejected=true identity_only=true');
fs.rmSync(tmp,{recursive:true,force:true});

console.log('WU21_PACKAGE_SOURCE_FALSIFICATION_PASS remaining_repository_bytes_verified=true quarantined_absent=3 reintroduction_rejected=true no_google_drive=true missing_fails=true corrupt_fails=true no_network_fallback=true');
