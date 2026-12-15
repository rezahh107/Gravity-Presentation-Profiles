// Isolated GPP logic controls. These deliberately do not claim host/browser qualification.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../../assets/js/srwf-gravity-flow-entry-detail.js', import.meta.url), 'utf8');
const name = 'gravityflow_approval_new_status_step_17';
const attributes = () => {
    const values = new Map();
    return {getAttribute: key => values.get(key) ?? null,
        setAttribute: (key, value) => values.set(key, value), removeAttribute: key => values.delete(key)};
};
function fixture({legacy = false, change = () => {}, mode = 'read-only'} = {}) {
    const listeners = new Map(), windowListeners = new Map();
    const form = {elements: [], addEventListener: (key, fn) => listeners.set(key, fn)};
    const buttons = ['approved', 'rejected', 'revert'].map(value => {
        const button = {...attributes(), value, name: legacy ? '' : name, form};
        button.closest = () => button;
        return button;
    });
    const region = {...attributes(), dataset: {}, querySelectorAll: () => buttons,
        contains: button => buttons.includes(button), insertBefore: feedback => {region.feedback = feedback;}};
    const hidden = legacy ? {name, parentElement: region} : null;
    const groups = [region];
    form.elements = [...buttons, ...(hidden ? [hidden] : [])];
    form.querySelector = () => hidden;
    form.querySelectorAll = () => groups;
    const dossier = {dataset: {gppReviewMode: mode}, closest: () => form, querySelector: () => null};
    change({form, buttons, region, hidden, groups});
    runInNewContext(source, {
        document: {readyState: 'complete', querySelectorAll: () => [dossier], createElement: attributes},
        window: {addEventListener: (key, fn) => windowListeners.set(key, fn)},
    });
    return {form, buttons, region, dossier, listeners, windowListeners};
}
function payload(f, values) {
    const data = new FormData();
    for (const value of values) data.append(name, value);
    f.listeners.get('formdata')?.({formData: data});
    assert.deepEqual(data.getAll(name), values); // no mutation of the native payload
}
function click(f, button = f.buttons[0]) {
    let prevented = false, stopped = false;
    f.listeners.get('click')?.({target: button, preventDefault: () => {prevented = true;},
        stopImmediatePropagation: () => {stopped = true;}});
    assert.equal(prevented, stopped);
    return prevented;
}
function busy(f) {return f.region.dataset.gppReviewActionBusy === '1';}
function bound(f) {return f.dossier.dataset.gppReviewActionBusyBound === '1';}

for (const legacy of [true, false]) {
    test(`${legacy ? 'legacy hidden' : 'named submitter'}: only material payload enters busy; native controls remain enabled`, () => {
        const f = fixture({legacy});
        assert.equal(bound(f), true);
        assert.equal(click(f), false);
        payload(f, []); payload(f, ['unknown']);
        assert.equal(busy(f), false);
        payload(f, ['approved']);
        assert.equal(busy(f), true);
        assert.equal(f.region.feedback.hidden, false);
        assert.equal(f.region.getAttribute('aria-busy'), 'true');
        assert.ok(f.buttons.every(button => button.getAttribute('aria-disabled') === 'true' && button.disabled === undefined));
        assert.equal(click(f), true);
        f.windowListeners.get('pageshow')({persisted: true});
        assert.equal(busy(f), false);
        assert.equal(f.region.feedback.hidden, true);
        assert.ok(f.buttons.every(button => button.getAttribute('aria-disabled') === null));
        assert.equal(click(f), false);
    });
}

test('named carrier rejects ambiguous payload and absent action button', () => {
    const f = fixture({change: ({buttons, form}) => {buttons.pop(); form.elements.pop();}});
    assert.equal(bound(f), true);
    payload(f, ['approved', 'rejected']); payload(f, ['revert']);
    assert.equal(busy(f), false);
    payload(f, ['rejected']);
    assert.equal(busy(f), true);
});

test('named carrier preserves prior aria state on restore', () => {
    const f = fixture({change: ({buttons}) => buttons[0].setAttribute('aria-disabled', 'false')});
    payload(f, ['revert']);
    f.windowListeners.get('pageshow')({persisted: true});
    assert.equal(f.buttons[0].getAttribute('aria-disabled'), 'false');
});

for (const [label, change] of [
    ['multiple action regions', ({groups, region}) => groups.push(region)],
    ['mixed step names', ({buttons}) => {buttons[1].name = name + '2';}],
    ['foreign form owner', ({buttons}) => {buttons[1].form = {};}],
    ['duplicate action values', ({buttons}) => {buttons[1].value = buttons[0].value;}],
    ['conflicting same-name field', ({form}) => form.elements.push({name})],
    ['unknown carrier names', ({buttons}) => buttons.forEach(button => {button.name = 'other_action';})],
    ['missing region', ({groups}) => groups.pop()],
]) {
    test(`${label} leaves native form untouched`, () => {
        const f = fixture({change});
        assert.equal(bound(f), false); assert.equal(f.listeners.size, 0); assert.equal(f.region.feedback, undefined);
    });
}

test('non-read-only dossier remains untouched', () => {
    const f = fixture({mode: 'editable'});
    assert.equal(bound(f), false); assert.equal(f.listeners.size, 0);
});
