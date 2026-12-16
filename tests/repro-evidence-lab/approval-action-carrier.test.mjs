// Isolated policy controls; simulated navigation events are NOT host or browser qualification.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../../assets/js/srwf-gravity-flow-entry-detail.js', import.meta.url), 'utf8');
const attributes = () => {
    const values = new Map();
    return {getAttribute: key => values.get(key) ?? null,
        setAttribute: (key, value) => values.set(key, value), removeAttribute: key => values.delete(key)};
};
function fixture({change = () => {}, mode = 'read-only', supported = true} = {}) {
    const listeners = new Map(), navigationListeners = new Map(), windowListeners = new Map();
    const form = {addEventListener: (key, fn) => listeners.set(key, fn)};
    // Deliberately unrelated names/values; GPP has no need to interpret them.
    const buttons = ['first', 'second', 'third'].map(value => {
        const button = {...attributes(), type: 'submit', name: 'host-renamed', value, form, disabled: false};
        button.closest = () => button;
        return button;
    });
    const allControls = [...buttons];
    const carriers = [];
    const region = {...attributes(), dataset: {}, isConnected: true, closest: () => form,
        contains: button => buttons.includes(button), querySelectorAll: () => carriers,
        prepend: feedback => {region.feedback = feedback;}};
    const regions = [region];
    form.querySelectorAll = () => regions;
    const dossier = {dataset: {gppReviewMode: mode}, closest: () => form, querySelector: () => null};
    change({form, buttons, region, regions, allControls, carriers});
    runInNewContext(source, {
        document: {readyState: 'complete', querySelectorAll: selector => selector === 'button,input' ? allControls : [dossier], createElement: attributes},
        window: {navigation: supported ? {addEventListener: (key, fn) => navigationListeners.set(key, fn)} : undefined,
            NavigateEvent: {prototype: {sourceElement: null, formData: null}},
            addEventListener: (key, fn) => windowListeners.set(key, fn)},
    });
    return {form, buttons, region, dossier, listeners, navigationListeners, windowListeners, allControls, carriers};
}
function start(f, sourceElement = f.buttons[0], changes = {}) {
    const controller = new AbortController();
    // Even reading the carrier's contents would fail this unit control.
    const data = new Proxy({}, {get() {throw new Error('Payload must remain opaque to GPP');}});
    const event = {isTrusted: true, sourceElement, formData: data,
        destination: {sameDocument: false}, signal: controller.signal, ...changes};
    f.navigationListeners.get('navigate')?.(event);
    return {controller, event};
}
function click(f, control = f.buttons[0]) {
    let prevented = false, stopped = false;
    f.listeners.get('click')?.({target: control, preventDefault: () => {prevented = true;},
        stopImmediatePropagation: () => {stopped = true;}});
    assert.equal(prevented, stopped);
    return prevented;
}
const busy = f => f.region.dataset.gppReviewActionBusy === '1';
const bound = f => f.dossier.dataset.gppReviewActionBusyBound === '1';
function assertIdle(f) {
    assert.equal(busy(f), false);
    assert.equal(f.region.feedback.hidden, true);
    assert.equal(click(f), false);
}
function assertBusy(f) {
    assert.equal(busy(f), true);
    assert.equal(f.region.feedback.hidden, false);
    assert.equal(f.region.feedback.getAttribute('role'), 'status');
    assert.equal(f.region.feedback.getAttribute('aria-live'), 'polite');
    assert.equal(f.region.feedback.getAttribute('aria-atomic'), 'true');
    assert.equal(f.region.getAttribute('aria-busy'), 'true');
    assert.ok(f.buttons.every(button => button.getAttribute('aria-disabled') === 'true' && !button.disabled));
    assert.equal(click(f), true);
}
test('native submitter: observed POST enters feedback without reading carrier and cancellation restores', () => {
    const f = fixture({change: ({buttons, region}) => {
        buttons[0].setAttribute('aria-disabled', 'false');
        region.setAttribute('aria-busy', 'false');
    }});
    assert.equal(bound(f), true);
    assert.equal(f.listeners.has('formdata'), false);
    assert.equal(f.listeners.has('submit'), false);
    assertIdle(f);
    const {controller, event} = start(f);
    assertBusy(f);
    event.defaultPrevented = true;
    controller.abort();
    assertIdle(f);
    assert.equal(f.buttons[0].getAttribute('aria-disabled'), 'false');
    assert.equal(f.buttons[1].getAttribute('aria-disabled'), null);
    assert.equal(f.region.getAttribute('aria-busy'), 'false');
});
function legacyFixture() {
    return fixture({change: ({allControls, form, buttons, carriers}) => {
        buttons.forEach(button => {button.name = '';});
        allControls.push({type: 'submit', form, name: 'unrelated'});
        carriers.push({form, disabled: false, name: 'arbitrary-host-field', value: buttons[0].value});
    }});
}
function legacyPost(f, values = [f.carriers[0]?.value], changes = {}) {
    const carrier = f.carriers[0];
    const payload = {getAll(name) {
        assert.equal(name, carrier.name, 'Only the sole native region field may be read');
        return values;
    }};
    return start(f, f.form, {formData: payload, ...changes});
}
test('shared form, programmatic actual POST: unique native hidden action permits busy independent of click lifetime', () => {
    const f = legacyFixture();
    assertIdle(f);
    const {controller, event} = legacyPost(f);
    assertBusy(f);
    event.defaultPrevented = true;
    controller.abort();
    assertIdle(f);
});
test('form-origin POST without an explicit action carrier is ambiguous even with exclusive submitters', () => {
    const f = fixture();
    start(f, f.form); assertIdle(f);
    f.allControls.push({type: 'submit', form: f.form});
    start(f, f.form); assertIdle(f);
    start(f); assertBusy(f);
});
test('form-origin POST rejects missing, duplicate, foreign, disabled, stale or non-action carriers', () => {
    for (const change of [
        f => f.carriers.pop(),
        f => f.carriers.push({...f.carriers[0]}),
        f => {f.carriers[0].form = {};},
        f => {f.carriers[0].disabled = true;},
        f => {f.carriers[0].name = '';},
        f => {f.carriers[0].value = 'unrelated';},
        f => {f.buttons[1].value = f.buttons[0].value;},
        f => {f.buttons[1].name = 'named-action';},
    ]) {
        const f = legacyFixture(); change(f);
        // No carrier must be read until it is uniquely qualified.
        legacyPost(f); assertIdle(f);
    }
    const f = legacyFixture();
    for (const values of [[], ['unrelated'], [f.carriers[0].value, f.carriers[0].value]]) {
        legacyPost(f, values); assertIdle(f);
    }
    // A genuine unrelated submitter cannot borrow the Review carrier.
    start(f, f.allControls[3], {formData: {getAll: () => [f.carriers[0].value]}});
    assertIdle(f);
    legacyPost(f); assertBusy(f);
});
test('unrelated, non-POST, canceled, untrusted, or already-aborted navigation never enters busy', () => {
    const f = fixture();
    const aborted = new AbortController(); aborted.abort();
    for (const [sourceElement, changes] of [
        [{type: 'submit', form: {}}, {}], [null, {}], [f.buttons[0], {formData: null}],
        [f.buttons[0], {destination: {sameDocument: true}}], [f.buttons[0], {defaultPrevented: true}],
        [f.buttons[0], {isTrusted: false}], [f.buttons[0], {signal: aborted.signal}],
    ]) {start(f, sourceElement, changes); assertIdle(f);}
    f.region.isConnected = false;
    start(f); assertIdle(f);
});
test('navigation recovery and bfcache restore; previous abort cannot reset a later lifetime', () => {
    const f = fixture();
    const previous = start(f).controller;
    assertBusy(f);
    f.windowListeners.get('pageshow')({persisted: false}); assertBusy(f);
    f.windowListeners.get('pageshow')({persisted: true}); assertIdle(f);
    start(f); assertBusy(f);
    previous.abort(); assertBusy(f);
    f.navigationListeners.get('navigateerror')();
    assertBusy(f);
    assert.match(f.region.feedback.textContent, /وضعیت ثبت نتیجه مشخص نیست/);
    f.windowListeners.get('pageshow')({persisted: true}); assertIdle(f);
    assert.equal(f.region.feedback.textContent, 'در حال ثبت نتیجه…');
    const {controller} = start(f); assertBusy(f);
    controller.abort();
    assertBusy(f);
    assert.match(f.region.feedback.textContent, /صفحه را تازه‌سازی کنید/);
});
for (const [label, options] of [
    ['missing browser capability', {supported: false}],
    ['multiple action regions', {change: ({regions, region}) => regions.push(region)}],
    ['missing action region', {change: ({regions}) => regions.pop()}],
    ['no owned action controls', {change: ({buttons}) => buttons.forEach(button => {button.form = {};})}],
    ['non-review dossier', {mode: 'editable'}],
]) {
    test(`${label} leaves native form untouched`, () => {
        const f = fixture(options);
        assert.equal(bound(f), false);
        assert.equal(f.listeners.size, 0);
        assert.equal(f.navigationListeners.size, 0);
        assert.equal(f.region.feedback, undefined);
    });
}
