# WU21 Reproducible Simulation Evidence Lab

This repository contains a bounded GitHub Actions Evidence Lab for `WU-GPP-GF-REPRO-EVIDENCE-LAB-21`. Its maximum positive claim is **`PROVEN_IN_REPRODUCIBLE_SIMULATION`**. It is not a production-equivalence certificate and performs no target-production read-back.

## Pinned simulation environment

The paragraph below records the historical initial WU21 baseline. Under GPP-CI-PACKAGE-SOURCE-OPEN-20261203, source eligibility is not restricted to repository fixtures. The GPP-23 independent Draft candidate introduces a selected-package profile for the WU21 Gravity pair, with the original manifest retained as the repository baseline. The candidate selects the already authorized Drive baseline to test actual retrieval of the same bytes. The exact profile and acquisition receipt are bound to observed runtime evidence; a missing source or mismatch fails, never falls back. This is a staged migration: other consumers still require reconciliation, and alternate Gravity Flow behavior and actual new CI results remain unproven until executed.

The machine-readable configuration is `tests/repro-evidence-lab/lab-config.json`. The lab pins WordPress 6.8.3, PHP 8.2.34, MariaDB 11.4.8 (including the declared image digest), WP-CLI 2.12.0 with SHA-256 verification, Node 22.19.0, Playwright 1.55.0/Chromium, Gravity Forms 3.1.1.1 and Gravity Flow 3.1.0. The two proprietary plugin ZIPs are fetched from the owner-approved public Drive file IDs and are rejected before extraction unless their exact byte size and SHA-256 match the configuration.

The lab also pins WordPress to the non-empty `/%postname%/` permalink structure. This is a simulation-host prerequisite derived from the exact Gravity Flow 3.1.0 implementation: its internal Inbox endpoint advertises a `/<rest-prefix>/gravityflow/internal/...` path via `rest_get_url_prefix()` rather than WordPress's plain-permalink `?rest_route=` form. WU21 therefore requires the ephemeral host to route `/wp-json/...` through WordPress and proves that route over HTTP before browser assertions run. This does **not** assert that the target production host uses the same permalink, web-server, theme, cache or CDN configuration; those facts remain `NOT_PROVEN`.

The evidence artifact records the checked-out repository commit, workflow path and workflow-definition SHA-256, GitHub run identity, configuration SHA-256, runtime versions, observed WordPress permalink/REST-prefix/theme values, and observed package hashes/sizes.

## Exact Gravity Flow seams under test

The lab uses only seams evidenced in the exact Gravity Flow 3.1.0 package: `gravityflow_columns_inbox_table`, `gravityflow_inbox_field_value`, `Gravity_Flow_API::get_current_step()`, `Gravity_Flow_API::get_inbox_entries()`, `get_inbox_search_criteria()`, `get_inbox_paging()`, `get_inbox_sorting()`, `Gravity_Flow_Inbox::display()`, the native `inbox/changes` refresh endpoint and its internal REST base-route construction, and the bundled native Inbox grid behavior (`gflow-inbox-search`, `setQuickFilter`, `applyTransaction`, AG Grid sorting/pagination and Entry Details links). The host remains authoritative for assignment, authorization, workflow, queue/search/index, refresh, pagination and navigation.

The WU21 adapter is a test-only MU plugin. It adds four presentation columns through the two source-backed Inbox filters and reads host state through the admitted portable semantic-binding contract. It creates no custom workflow, queue, search engine, authorization system, scheduler, REST application or parallel state store.

## Synthetic fixture boundary

CI creates two Gravity Forms with different synthetic field IDs, one native Gravity Flow Approval step per form, and 25 base entries assigned by Gravity Flow to a synthetic operator account. All names use the `WU21 ...` prefix and all test email addresses use `example.invalid`. No production entry, student, form, field, workflow step, page or route identifier is copied into the lab.

The two form contexts deliberately use different name/photo field IDs. `student.full_name`, `workflow.current_step` and `entry.created_at` are PROVEN in both synthetic binding sets. `student.photo` is PROVEN only for Alpha; Beta contains a host value but the binding is `NOT_PROVEN`, so the adapter must return nothing rather than cross-form fallback. `school.name` remains `UNBOUND` and `workflow.due_at` remains `NOT_PROVEN`; neither column is activated.

## Runtime behavior and evidence gating

PHP/runtime tests exercise native assignment, authorization isolation, form filtering, sorting, explicit API paging, native task navigation, native Inbox markup, source-backed refresh mechanics and multi-form semantic extraction. Playwright logs into the real ephemeral WordPress admin and exercises the real Gravity Flow AG Grid for render, quick search, sorting, pagination, Entry Details navigation, reload/re-render and native polling refresh. During the refresh test, a synthetic entry is created through WP-CLI while the Inbox is open; the test waits for Gravity Flow's own polling/`inbox/changes`/`applyTransaction` path to add it, then deletes it and waits for the native grid to remove it.

Before browser execution, the lab performs an HTTP negative-control probe against the real native `inbox/changes` route without its required access token. The probe must reach WordPress REST and fail as `rest_missing_callback_param`; an HTML front-controller response or an unregistered route fails the lab. This keeps the polling proof tied to the native Gravity Flow lifecycle instead of substituting a test endpoint or direct grid mutation.

A mechanic receives `PROVEN_IN_REPRODUCIBLE_SIMULATION` only when every test listed as required for that mechanic is `PASS`. A failed or missing required test leaves the mechanic `NOT_PROVEN`. The content-addressed evidence validator rejects any failed/not-run required test, any package/runtime identity mismatch, any digest mismatch, or any attempt to upgrade production equivalence.

## Raw Native Inbox baseline capture

The existing WU21 integrated visual/runtime host also performs the Owner-approved paired Inbox baseline capture automatically from `tests/visual-regression/inbox-visual-diagnostics.mjs`. Once the same pinned WU21 host has been established, the capture can also be invoked directly with `node tests/repro-evidence-lab/native-inbox-baseline-capture.mjs`.

`RAW_NATIVE` means the authentic Gravity Flow Inbox on the synthetic fixture with only GPP Inbox presentation callbacks detached for that one WU21 evidence request. The detachment is implemented only by the test MU-plugin and does not disable or replace Gravity Flow/AG Grid behavior, query/state, native controls, navigation or Live Refresh. `NATIVE_FIRST_GPP` is the matching ordinary request through the current GPP Native-First presentation. The paired captures use the same route, runtime, host fixture and synthetic data.

Every run captures four required scenarios: desktop at 1440 CSS px, mobile at 390 CSS px, narrow mobile at 320 CSS px, and genuine Chromium tab zoom at 200%. The 200% case reuses the qualified Matrix-J mechanism (`chrome.tabs.setZoom` with `chrome.tabs.getZoom` verification plus effective CSS viewport contraction); CSS zoom, root-font scaling, device-scale substitution and screenshot scaling are not accepted as 200% evidence.

Machine-readable evidence and screenshots are emitted under `visual-regression-diagnostics/native-inbox-baseline/`. Scenario filenames distinguish `RAW_NATIVE` from `NATIVE_FIRST_GPP`, and `manifest.json` indexes the four paired scenarios. Because this directory is inside the existing WU21 visual diagnostics tree, its JSON and PNG files are included by the existing recursive content-addressed evidence manifest.

The baseline sub-artifact may report **`PROVEN_IN_REPRODUCIBLE_RUNTIME`** for what actually executed in that pinned runtime. It does not establish target-production equivalence, Owner-site visual acceptance, runtime Golden approval or `APPROVED_VISUAL_CONTRACT` activation; those remain explicitly `NOT_PROVEN`/`NOT_ACTIVATED` in the capture evidence.

## Downstream consumption

A downstream WU may cite the immutable WU21 evidence artifact for the portable mechanics whose required tests passed, but only with the evidence class `PROVEN_IN_REPRODUCIBLE_SIMULATION`. It must independently obtain target evidence before claiming exact production plugin versions, licenses/configuration, Form/Field/Step/Page/route IDs, or cache/CDN/theme/server facts. Those production-specific facts remain `UNBOUND` or `NOT_PROVEN` here.

`production_equivalence.state` is permanently `NOT_PROVEN` for this lab artifact.
