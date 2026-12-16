import assert from 'node:assert/strict';

// Browser-observed Native Inbox text. No private PHP service, displayKey,
// gflow_config or rowData is used by this witness.
export function snapshotNativeInbox(columns) {
  const one = (scope, selector) => {
    const nodes = scope.querySelectorAll(selector);
    if (nodes.length !== 1) throw Error('NATIVE_CELL_WITNESS_AMBIGUOUS: ' + selector);
    return nodes[0];
  };
  const visible = el => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };
  const root = one(document, '[data-js="gflow-inbox"]');
  if (!visible(one(root, '.ag-root-wrapper'))) throw Error('NATIVE_CELL_WITNESS_GRID_HIDDEN');
  const rows = [...root.querySelectorAll('.ag-center-cols-container > .ag-row')].map(row => {
    if (!visible(row)) throw Error('NATIVE_CELL_WITNESS_ROW_HIDDEN');
    const id = row.getAttribute('row-id');
    if (!/^[1-9][0-9]*$/.test(id || '') || !Number.isSafeInteger(Number(id)))
      throw Error('NATIVE_CELL_WITNESS_ROW_ID');
    const cells = {};
    for (const [semantic, field] of Object.entries(columns)) {
      if (!/^[1-9][0-9]*(?:\.[0-9]+)?$/.test(String(field))) throw Error('NATIVE_CELL_WITNESS_FIELD_ID');
      const cell = one(row, `.ag-cell[col-id="${field}"]`);
      if (!visible(cell)) throw Error('NATIVE_CELL_WITNESS_CELL_HIDDEN');
      cells[semantic] = cell.innerText.trim();
    }
    return {id: Number(id), cells};
  });
  return {
    current: one(root, '[ref="lbCurrent"]').innerText.trim(),
    total: one(root, '[ref="lbTotal"]').innerText.trim(),
    nextDisabled: one(root, '[ref="btNext"]').classList.contains('ag-disabled'),
    rows,
  };
}

export function assertNativeCellParity(snapshots, expectedIds, actualCells) {
  assert.ok(expectedIds.length && expectedIds.every(id => Number.isSafeInteger(id) && id > 0));
  assert.equal(new Set(expectedIds).size, expectedIds.length, 'NATIVE_CELL_WITNESS_EXPECTED_DUPLICATE');
  const expectedPages = Math.ceil(expectedIds.length / 20);
  assert.equal(snapshots.length, expectedPages, 'NATIVE_CELL_WITNESS_PAGE_COUNT');
  const observed = new Map();
  for (const [i, snapshot] of snapshots.entries()) {
    assert.equal(snapshot.current, String(i + 1), 'NATIVE_CELL_WITNESS_PAGE_IDENTITY');
    assert.equal(snapshot.total, String(expectedPages), 'NATIVE_CELL_WITNESS_PAGE_TOTAL');
    assert.equal(snapshot.nextDisabled, i + 1 === expectedPages, 'NATIVE_CELL_WITNESS_NEXT_STATE');
    assert.equal(snapshot.rows.length, Math.min(20, expectedIds.length - i * 20), 'NATIVE_CELL_WITNESS_PAGE_INCOMPLETE');
    for (const {id, cells} of snapshot.rows) {
      assert.ok(Number.isSafeInteger(id) && id > 0 && !observed.has(id), 'NATIVE_CELL_WITNESS_DUPLICATE_OR_INVALID_ID');
      assert.deepEqual(Object.keys(cells).sort(), ['national_id','school_grade','student_name']);
      assert.ok(Object.values(cells).every(value => typeof value === 'string'));
      observed.set(id, cells);
    }
  }
  const sorted = ids => [...ids].sort((a,b) => a-b);
  assert.deepEqual(sorted(observed.keys()), sorted(expectedIds), 'NATIVE_CELL_WITNESS_MEMBERSHIP');
  assert.deepEqual(Object.keys(actualCells).sort(), expectedIds.map(String).sort(), 'INBOX2_CELL_WITNESS_MEMBERSHIP');
  for (const [id, cells] of observed)
    assert.deepEqual(actualCells[String(id)], cells, 'INBOX2_NATIVE_RENDERED_CELL_PARITY: entry ' + id);
  return {pages: expectedPages, entries: observed.size, cells: observed.size * 3};
}

// Existing WU21 fixture has the admitted default native 20-row pager.
// A missing/virtualized row is a witness failure, never an empty-list PASS.
export async function observeNativeCellParity(page, columns, expectedIds, actualCells) {
  assert.equal(new Set(Object.values(columns).map(String)).size, 3, 'NATIVE_CELL_WITNESS_COLUMN_IDENTITY');
  const snapshots = [];
  for (let i = 1; i <= Math.ceil(expectedIds.length / 20); ++i) {
    await page.waitForFunction(({i, count}) => {
      const roots = document.querySelectorAll('[data-js="gflow-inbox"]');
      if (roots.length !== 1) return false;
      const root = roots[0];
      return root.querySelector('[ref="lbCurrent"]')?.innerText.trim() === String(i) &&
        root.querySelectorAll('.ag-center-cols-container > .ag-row').length === count;
    }, {i, count: Math.min(20, expectedIds.length - (i - 1) * 20)}, {timeout: 15000});
    snapshots.push(await page.evaluate(snapshotNativeInbox, columns));
    if (i < Math.ceil(expectedIds.length / 20)) {
      const next = page.locator('[data-js="gflow-inbox"] [ref="btNext"]');
      assert.equal(await next.count(), 1, 'NATIVE_CELL_WITNESS_NEXT_AMBIGUOUS');
      assert.equal(snapshots.at(-1).nextDisabled, false, 'NATIVE_CELL_WITNESS_NEXT_DISABLED');
      await next.click();
    }
  }
  return assertNativeCellParity(snapshots, expectedIds, actualCells);
}
