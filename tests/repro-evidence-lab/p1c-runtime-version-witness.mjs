// Pure check extracted for next P1C evidence producer change, not a browser runtime.
import assert from 'node:assert/strict';
export function verifyObservedVersions(observed, expected) {
  const keys=['wordpress','gravityforms','gravityflow','elementor'];
  for(const key of keys) {
    assert.equal(typeof expected[key],'string',`Missing expected ${key} version`);
    assert.ok(expected[key].length>0,`Empty expected ${key} version`);
    assert.equal(observed[key],expected[key],`Observed ${key} runtime mismatch`);
  }
  return Object.fromEntries(keys.map(key=>[key,observed[key]]));
}
