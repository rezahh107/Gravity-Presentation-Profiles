// Real Chromium, synthetic forms, no WordPress/Gravity Flow qualification.
// Serialization alone must not block a later native submission.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const source = readFileSync(new URL('../../assets/js/srwf-gravity-flow-entry-detail.js', import.meta.url), 'utf8');
const name = 'gravityflow_approval_new_status_step_17';

for (const legacy of [true, false]) {
    for (const enabled of [false, true]) {
        test(`${legacy ? 'hidden' : 'named'} / ${enabled ? 'GPP' : 'native control'}: non-submitting serialization does not block a later valid submit`, async () => {
            const browser = await chromium.launch({
                headless: true,
                ...(process.env.GPP_TEST_CHROMIUM ? { executablePath: process.env.GPP_TEST_CHROMIUM } : {}),
            });
            try {
                const context = await browser.newContext({ offline: true });
                const page = await context.newPage();
                await page.setContent(`<form><div class="gpp-entry-dossier" data-gpp-entry-detail="ready" data-gpp-review-mode="read-only"></div><input id="required" required><div class="gravityflow-action-buttons">${legacy ? `<input type="hidden" id="gravityflow_approval_new_status_step" name="${name}" value="approved">` : ''}<button type="submit" ${legacy ? '' : `name="${name}"`} value="approved">Approve</button></div></form>`);
                if (enabled) await page.addScriptTag({ content: source });
                const result = await page.evaluate(actionName => {
                    const form = document.querySelector('form');
                    const button = form.querySelector('button');
                    const region = button.parentElement;
                    let submits = 0;
                    let clicks = 0;
                    let serializations = 0;
                    button.addEventListener('click', () => clicks++);
                    form.addEventListener('submit', event => { submits++; event.preventDefault(); });
                    form.addEventListener('formdata', () => serializations++);
                    const initialBusy = region.dataset.gppReviewActionBusy === '1';
                    const validBefore = form.checkValidity();
                    const payload = new FormData(form, button).getAll(actionName);
                    const afterSerialization = { busy: region.dataset.gppReviewActionBusy === '1', submits, clicks, serializations };
                    form.querySelector('#required').value = 'synthetic valid value';
                    const validAfter = form.checkValidity();
                    button.click();
                    return { initialBusy, validBefore, payload, afterSerialization, validAfter, clicks, submits };
                }, name);
                console.log(JSON.stringify({ legacy, enabled, browser: browser.version(), scriptSHA256: createHash('sha256').update(source).digest('hex'), result }));
                assert.equal(result.initialBusy, false);
                assert.equal(result.validBefore, false);
                assert.deepEqual(result.payload, ['approved']);
                assert.equal(result.afterSerialization.submits, 0);
                assert.equal(result.afterSerialization.clicks, 0);
                assert.equal(result.afterSerialization.serializations, 1);
                assert.equal(result.validAfter, true);
                assert.deepEqual({ busy: result.afterSerialization.busy, clicks: result.clicks, submits: result.submits }, { busy: false, clicks: 1, submits: 1 });
            } finally {
                await browser.close();
            }
        });
    }
}
