(() => {
    'use strict';

    function bindPreview(dossier) {
        if (dossier.dataset.gppPreviewBound === '1') return;

        const dialog = dossier.querySelector('[data-gpp-image-dialog]');
        if (!dialog || typeof dialog.showModal !== 'function') return;

        const image = dialog.querySelector('[data-gpp-image-full]');
        const close = dialog.querySelector('[data-gpp-image-close]');
        let trigger = null;
        let scrollX = 0;
        let scrollY = 0;

        const restore = () => {
            window.scrollTo(scrollX, scrollY);
            if (trigger && typeof trigger.focus === 'function') {
                trigger.focus({ preventScroll: true });
            }
        };

        dossier.querySelectorAll('[data-gpp-image-preview]').forEach(button => {
            button.addEventListener('click', () => {
                trigger = button;
                scrollX = window.scrollX;
                scrollY = window.scrollY;
                image.src = button.dataset.gppImageSrc || '';
                image.alt = button.dataset.gppImageName || '';
                dialog.showModal();
                close?.focus({ preventScroll: true });
            });
        });

        close?.addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', event => {
            if (event.target === dialog) dialog.close();
        });
        dialog.addEventListener('close', restore);
        dossier.dataset.gppPreviewBound = '1';
    }

    function bindReviewActionBusy(dossier) {
        if (dossier.dataset.gppReviewActionBusyBound === '1') return;
        if (dossier.dataset.gppReviewMode !== 'read-only') return;

        // A formdata event also occurs when code merely serializes a form.
        // Observe the browser's POST navigation, never the host's literal
        // carrier names, action values, confirmation code, or submission handlers.
        const navigation = window.navigation;
        const eventType = window.NavigateEvent?.prototype;
        if (!navigation || !eventType || !('sourceElement' in eventType) || !('formData' in eventType)) return;

        const form = dossier.closest('form');
        if (!form) return;
        const regions = form.querySelectorAll('.gravityflow-action-buttons');
        if (regions.length !== 1) return;
        const region = regions[0];
        const submitters = () => [...document.querySelectorAll('button,input')].filter(control =>
            control.form === form && ['submit', 'image'].includes(control.type));
        const actions = () => submitters().filter(control => region.contains(control));
        if (!actions().length) return;

        const feedback = document.createElement('span');
        feedback.className = 'gpp-review-action-busy-feedback';
        feedback.hidden = true;
        feedback.lang = 'fa';
        feedback.dir = 'rtl';
        feedback.setAttribute('role', 'status');
        feedback.setAttribute('aria-live', 'polite');
        feedback.setAttribute('aria-atomic', 'true');
        feedback.textContent = 'در حال ثبت نتیجه…';
        region.prepend(feedback);

        let busy = null;
        const pendingText = feedback.textContent;
        const restore = () => {
            if (!busy) return;
            const previous = busy;
            busy = null;
            delete region.dataset.gppReviewActionBusy;
            if (previous.ariaBusy === null) region.removeAttribute('aria-busy');
            else region.setAttribute('aria-busy', previous.ariaBusy);
            feedback.hidden = true;
            feedback.textContent = pendingText;
            previous.controls.forEach((value, control) => {
                if (value === null) control.removeAttribute('aria-disabled');
                else control.setAttribute('aria-disabled', value);
            });
        };

        const markUnknown = () => {
            if (!busy) return;
            // A navigation failure does not prove that the server did not
            // commit the request. Require a fresh host page before retrying.
            feedback.textContent = 'وضعیت ثبت نتیجه مشخص نیست. پیش از تلاش دوباره، صفحه را تازه‌سازی کنید.';
        };

        navigation.addEventListener('navigate', event => {
            if (busy || !event.isTrusted || event.defaultPrevented || !event.formData
                || !event.signal || event.signal.aborted || event.destination?.sameDocument !== false
                || !region.isConnected || region.closest('form') !== form) return;

            const controls = actions();
            if (!controls.length) return;
            // A form-origin POST has no submitter identity. Admit it only
            // when the sole native Review region explicitly carries one of
            // its unique unnamed action values in a single successful hidden
            // control. Read that exact field from the actual navigation's
            // payload, not a serialization event or a guessed click lifetime.
            // No host-specific field name, action literal, or version is used.
            if (event.sourceElement === form) {
                const carriers = [...region.querySelectorAll('input[type="hidden"]')];
                if (carriers.length !== 1 || controls.some(control => control.name)) return;
                const carrier = carriers[0];
                const values = controls.map(control => control.value);
                if (carrier.form !== form || carrier.disabled || !carrier.name
                    || values.some(value => typeof value !== 'string' || value === '')
                    || new Set(values).size !== values.length
                    || !values.includes(carrier.value)) return;
                const submitted = event.formData.getAll(carrier.name);
                if (submitted.length !== 1 || submitted[0] !== carrier.value) return;
            } else if (!controls.includes(event.sourceElement)) return;

            const current = {
                ariaBusy: region.getAttribute('aria-busy'),
                controls: new Map(controls.map(control => [control, control.getAttribute('aria-disabled')])),
            };
            busy = current;
            event.signal.addEventListener('abort', () => {
                if (busy !== current) return;
                if (event.defaultPrevented) restore();
                else markUnknown();
            }, { once: true });
            region.dataset.gppReviewActionBusy = '1';
            region.setAttribute('aria-busy', 'true');
            feedback.hidden = false;
            controls.forEach(control => control.setAttribute('aria-disabled', 'true'));
        });

        // UI-only protection during the observed navigation lifetime. The
        // host still owns its POST, authorization, duplicate/stale actions and
        // result; GPP never disables successful controls or changes payloads.
        form.addEventListener('click', event => {
            if (!busy) return;
            const control = event.target.closest('button,input');
            if (!actions().includes(control)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
        }, true);

        navigation.addEventListener('navigateerror', markUnknown);
        window.addEventListener('pageshow', event => {
            if (event.persisted) restore();
        });
        dossier.dataset.gppReviewActionBusyBound = '1';
    }

    function init() {
        document
            .querySelectorAll('.gpp-entry-dossier[data-gpp-entry-detail="ready"]')
            .forEach(dossier => {
                bindPreview(dossier);
                bindReviewActionBusy(dossier);
            });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init, { once: true });
    } else {
        init();
    }
})();