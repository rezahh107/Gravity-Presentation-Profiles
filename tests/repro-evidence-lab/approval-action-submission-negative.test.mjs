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

// Check the negative result while the new capability is actually bound. A
// synthetic dispatched event cannot masquerade as an authentic browser POST.
test('browser capability binds without host carrier and rejects serialization, invalid/cancelled submit and forged navigation', async () => {
    const browser = await chromium.launch({headless: true,
        ...(process.env.GPP_TEST_CHROMIUM ? {executablePath: process.env.GPP_TEST_CHROMIUM} : {})});
    try {
        const page = await browser.newPage({offline: true});
        await page.setContent('<form method="post"><div class="gpp-entry-dossier" data-gpp-entry-detail="ready" data-gpp-review-mode="read-only"></div><input required><div class="gravityflow-action-buttons"><button type="submit" name="renamed-by-host" value="new-value">Review</button></div></form>');
        await page.addScriptTag({content: source});
        const result = await page.evaluate(() => {
            const dossier = document.querySelector('.gpp-entry-dossier');
            const form = dossier.closest('form');
            const region = form.querySelector('.gravityflow-action-buttons');
            const button = region.querySelector('button');
            const snapshot = () => ({busy: region.dataset.gppReviewActionBusy === '1', hidden: region.querySelector('.gpp-review-action-busy-feedback')?.hidden, disabled: button.disabled});
            const bound = dossier.dataset.gppReviewActionBusyBound;
            const initial = snapshot();
            let submits = 0;
            form.addEventListener('submit', event => {submits++; event.preventDefault();});
            button.click(); // invalid native form: no submit event
            const invalid = snapshot();
            const payload = [...new FormData(form, button)];
            const serialized = snapshot();
            form.querySelector('input').value = 'synthetic';
            button.click(); // a real submit event canceled by the native owner
            const cancelled = snapshot();
            const event = new Event('navigate');
            Object.defineProperties(event, {formData: {value: new FormData(form, button)}, sourceElement: {value: button},
                destination: {value: {sameDocument: false}}, signal: {value: new AbortController().signal}});
            window.navigation.dispatchEvent(event);
            return {bound, initial, invalid, payload, serialized, cancelled, forged: snapshot(), trusted: event.isTrusted, submits};
        });
        console.log(JSON.stringify({browser: browser.version(), result}));
        assert.equal(result.bound, '1');
        assert.deepEqual(result.payload, [['renamed-by-host', 'new-value']]);
        assert.equal(result.submits, 1);
        assert.equal(result.trusted, false);
        for (const key of ['initial', 'invalid', 'serialized', 'cancelled', 'forged']) {
            assert.deepEqual(result[key], {busy: false, hidden: true, disabled: false});
        }
    } finally {await browser.close();}
});
