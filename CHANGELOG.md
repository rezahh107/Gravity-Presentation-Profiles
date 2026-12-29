# Changelog

All notable changes to Gravity Presentation Profiles will be documented here.

The project follows Semantic Versioning for production releases.

## [Unreleased]

### Changed

- Development tooling only: run supplementary and qualification CI suites against the selected host packages, enforce fail-closed Blocksy and Print qualification evidence contracts with HTTP script SHA-256 provenance, repair and wire the Native-First WU11 AG Grid host probe, and derive shared host-staging workflow invalidation from repository consumers. No change to runtime plugin behavior.

### Fixed

- Isolate Inbox 2 entries with incomplete/unqualified required field values (`''`, `'-'`, `'—'`, `null`, or raw HTML) or missing native display keys (`MISSING_NATIVE_DISPLAY_KEY`) into per-card warning cards across both Shortcode and Native Atomic views while keeping healthy cards visible; distinguish producer-missing-key Persian warning text from invalid-value text, emit privacy-safe throttled aggregate diagnostic logs for missing display keys (schema identifiers and affected/total counts only, with no entry IDs or values), and retain whole-queue fail-closed handling for structural, contract, and security errors.
- Apply the same `noCachePage()` protection (`DONOTCACHEPAGE`, `Cache-Control: private, no-store`, and `Vary: Cookie`) to pages containing a real Inbox 2 Native Atomic widget (`e-gpp-inbox-2`) via structural `_elementor_data` JSON inspection (including nested containers/sections) as to `[gpp_inbox_2]` Shortcode pages, without false positives from unrelated widgets mentioning `e-gpp-inbox-2` in text/settings or malformed JSON.

## [0.7.2] - 2026-12-27

### Changed

- Development tooling only: map Approval action-region changes to the existing MR2 behavioral qualification and keep the offline host-impact reviewer covered by repository CI. No change to runtime compatibility admission.

- Development tooling only: record one Gravity Forms 3.3.0 script error on the Gravity Flow Entry Detail page as `UPSTREAM_GF_KNOWN_ERROR_OBSERVED` in the WU21 and Journey page-error gates. Every other page error still fails them, with unit and real-browser negative controls. No change to runtime behavior.

### Fixed

- Keep Current / Safe Entry Detail action buttons at their 44px block size on narrow admin screens when Gravity Flow 3.1.3 renders its larger Gravity Forms action icons. The native icons and controls are unchanged.
- Match Full Width Entry Detail action icons to their button text color when Gravity Flow 3.1.3 renders Gravity Forms icons, as already done for its earlier Font Awesome icons.
- Attribute actual native Approval submissions to their owning Review controls without relying on fixed Gravity Flow field names or action values.
- Qualify Inbox 2 native task responses by their capabilities, exact authorized membership, canonical identities and unambiguous display headers rather than a fixed Gravity Flow version.

## [0.7.1] - 2026-12-15

### Added

- Added Persian and English in-plugin Help for configuring Inbox 2 through its independent shortcode or Native Atomic widget, including the required form and native Inbox page bindings.

### Fixed

- Preserve the admitted Inbox 2 source page when rendering the native Entry Detail return control, with revalidation of the saved source and a native Inbox fallback if its navigation context is unavailable or invalid. Added synthetic-host browser observations of the actual return interaction.
- Preserve previously qualified Inbox availability when Entry Detail setup advances the shared binding version, by revalidating unchanged sources against the host before activating the successor.
- Show a localized Entry Detail setup outcome for the exact selected form, distinguish configuration success from request authorization, and point administrators to Mapping & Binding Health without persisting another setup state.
- Recover Native Inbox column widths on a wider load after an interrupted auto-fit save by retaining one verified prior fit signature when native persisted widths lag behind the new fit provenance. Gravity Flow remains the owner of native column state and persistence; intentional manual widths remain protected.

## [0.7.0] - 2026-11-28

### Added

- Added the opt-in Native Atomic Inbox 2 widget for Elementor 4.4.0, with native Classes, Variables and responsive styling. The widget uses a data-free Twig/Twing shell and the existing Gravity Forms and Gravity Flow Inbox 2 pipeline.

### Changed

- Added exact-Head installed-ZIP qualification for the Native Atomic widget, including synthetic session-revocation and cross-user evidence checks.

## [0.6.0] - 2026-11-25

### Added

- Added a separate, opt-in GPP-owned `[gpp_inbox_2 form="…" native_page="…"]` read-only shortcode candidate, using existing GPP form/binding configuration and qualified Gravity Flow 3.1.0 Native Inbox membership and final-cell projection. The existing Native-First Inbox remains unchanged. Installed-ZIP synthetic-host tests cover authentication, authorized task IDs, permitted cells, Native Detail and stale-session handling. Real-person usability, host versions outside the qualified contract and national-ID disclosure policy remain outside release admission.

## [0.5.0] - 2026-10-20

### Added

- Added a bundled 17-topic offline product guide in Persian and English, reachable through native Gravity Forms Add-On Settings, with packaged WordPress `fa_IR` translations for GPP-owned administration.
- Added bounded Schema 1.1 operational color preference consumption on native Gravity Flow Inbox and GPP Entry Detail: `composition.surface_background`, `sections.heading_text`, and `labels.text` now change scoped, browser-computed paint when backed by validated immutable profile tokens. Print, workflow authority, and legacy SRWF Schema 1.0 presentation remain unchanged.
- Added a connected non-SRWF Gravity Forms profile acceptance scenario covering real Admin import, explicit per-form enable/disable, native validation/submission, visual preferences, and unaffected unrelated forms; its test package is a prepared fixture, not output from a live external LLM.

### Changed

- Improved Persian/English GPP administration through native WordPress user-locale handling, including Entry Detail design-variant controls, selected safe admin errors, and correct LTR mapping layout under English. GPP-owned operational frontend presentation remains Persian-only.
- Clarified Correction/User Input button hierarchy: native completion remains the primary action and optional native Save Progress has a secondary visual treatment where the host renders it; localized the existing Entry Detail mapping submission label without changing its behavior.
- Expanded pinned WordPress/Gravity Forms/Gravity Flow release qualification from the exact installed, non-symlinked ZIP to native Print with real field/choice mappings and two-page A4 PDF evidence, plus connected Entry Detail Admin setup, mapping repair, native Review display, source invalidation/requalification, and permission-denied checks. These are synthetic-host acceptance results, not proof of the Owner's live site or a physical print.
- Expanded authentic browser qualification for Blocksy Free Inbox/operator flows, native Inbox mixed-readiness and fallback row preservation, and Hello Elementor's built distribution assets. Gravity Flow retains native Grid/query/authorization authority; the checks do not imply universal theme or version compatibility.

### Fixed

- Corrected scoped Schema 1.1 `controls.border` projection onto native Gravity Forms Orbital text, email, select, and textarea control borders without overriding native focus/error/disabled states.
- Made committed-archive validation fail closed when Git metadata cannot be read, instead of silently accepting an incomplete archive inventory.
- Declared four existing nullable PHP parameters explicitly nullable to avoid PHP 8.4 deprecation notices without changing their accepted values or runtime semantics.

## [0.4.1] - 2026-10-07

### Changed

- Refined the admitted SRWF Inbox Correction / User Input experience with bounded centered gutters, Persian RTL field presentation with semantic LTR exceptions, and the native action labeled `اصلاح اطلاعات`; unrelated Status and User Input contexts retain their native presentation.

### Fixed

- Restored authorized wp-admin terminal management access for Approved/Rejected entries while ordinary frontend terminal presentation remains Result-only; Restart Workflow and Send to step remain native Gravity Flow controls.
- Fixed prospective supported-Inbox width recovery so widths legitimately auto-fitted at a narrower viewport can use wider available space on a later admitted mount without overriding legitimate manual/API width choices; already-persisted v0.4.0 stranded width state is not migrated or automatically repaired.

## [0.4.0] - 2026-10-06

### Added

- Added the bounded one-shot SRWF Inbox initial-geometry guard: on an admitted native Gravity Flow / AG Grid mount, saved fit-capable width overflow is normalized once through the public `sizeColumnsToFit()` API while native Grid state/ownership, legitimate narrow overflow, manual user resizing and later Live Refresh lifecycle remain host-owned.

### Changed

- Added the integrated SRWF Journey host qualification to the canonical exact-candidate release gate so future publication reuses the same fail-closed Journey runtime evidence instead of a second release-specific acceptance path.

### Fixed

- Hardened Review action-state presentation around Gravity Flow's native action payload lifecycle with accessible busy feedback and bounded duplicate-activation prevention, while fresh host read-back remains the only terminal truth.
- Converged Correction mode with the Entry Detail visual family around native Gravity Forms User Input, preserving host validation, conditional logic and editability while suppressing Print presentation only while correction is active.
- Converged authoritative Approved/Rejected outcomes to one result-only surface by removing repeated case identity and suppressing competing completed-case host regions while retaining the authorized GPP dossier Print and one canonical return to Inbox.

## [0.3.3] - 2026-10-03

### Changed

- Refined the SRWF Inbox Manual Refresh control as the accepted secondary utility presentation, including the bounded refresh icon, focus/busy states and responsive touch target, while preserving the existing same-page reload behavior and native Gravity Flow Live Refresh ownership.

### Fixed

- Removed runtime exact-version coupling from the optional PersianGravity Jalali consumer and Gravity Flow Timeline date admission, using proven public capability and authoritative source/provenance checks instead while preserving native fallback and host ownership.
- Fixed native Gravity Flow Inbox RTL horizontal-scroll header/body desynchronization by applying the Owner-authorized physical LTR axis only to the four runtime-proven AG Grid scroll participants, while preserving the accepted five-column RTL presentation, Persian text direction, native pagination, Grid state and one native horizontal scrollbar.

## [0.3.2] - 2026-10-02

### Changed

- Locked the WordPress plugin Author metadata to `Reza Hashemi Hosseini` and made exact Author identity a fail-closed invariant of source and packaged release validation.
- Refined the canonical Entry Detail `بازگشت به کارهای من` control as the primary navigation CTA across admitted native and GPP fallback return paths, using the semantic primary-blue treatment and a decorative RTL return arrow while leaving navigation/workflow behavior unchanged; Print remains the secondary outlined utility.

## [0.3.1] - 2026-10-01

### Fixed

- Restored bounded native Gravity Flow / AG Grid Inbox pager presentation: only the host `aria-hidden="true"` row-range summary is visually suppressed, the native page summary remains visible, and native First/Last controls remain reachable but visually secondary to Previous/Next, without replacing native pagination state, Search, Live Refresh, keyboard behavior, or Entry Detail navigation.

## [0.3.0] - 2026-10-01

### Added

- SRWF registration-operator journey presentation on native Gravity Flow Entry Detail: authoritative Approved/Rejected result presentation after fresh host read-back, same-operator correction orientation around native Revert → User Input → Review, and a canonical `بازگشت به کارهای من` route without replacing Gravity Flow confirmation, authorization, assignment, validation, or workflow mutation.
- Bounded native five-column SRWF Inbox projection when one authoritative form context and current PROVEN bindings are available. The final Owner-facing RTL order is `نام دانش‌آموز | کد ملی | مدرسه و پایه | تاریخ و ساعت ثبت | عملیات`; ambiguous or unsupported contexts fail closed to the native table.
- Optional PersianGravity Jalali presentation through the qualified public provider facade for proven host/system Gregorian date seams, with native date presentation retained when the provider/capability/result is unavailable or unqualified.

### Changed

- SRWF Inbox presentation is now Native-First: Gravity Flow / AG Grid retain the native Search, Settings, Fullscreen, rows/cells, sorting/filtering, pagination, Live Refresh, persisted Grid state, keyboard/navigation and Entry Detail routing, while GPP owns only the bounded page shell, manual document-reload utility, column/value presentation admitted above, and scoped paint/focus treatment. The earlier Card Mode transformation and viewport-breakout ownership are retired.
- Inbox presentation now consumes the real host width and aligns with the Entry Detail visual family without introducing a replacement Grid/pager or private Grid-state mechanism.
- Entry Detail asset delivery is gated by qualified request reachability; progressive-enhancement JavaScript is queued only after successful dossier admission. The dossier now shrinks to its actual host content box, and Full Width workflow guidance fails closed when the required native host update capability is unavailable.
- Print dossier CSS is delivered through Gravity Flow's native Print stylesheet seam with content-derived cache identity; Gravity Flow continues to own Print document construction, fresh authorization and browser Print dispatch.
- GPP lifecycle-changing Gravity Forms plugin-settings actions now participate atomically in the native Settings transaction: validation runs against an isolated preview and canonical state commits only after the complete host settings validation succeeds.
- Gravity Forms presentation assets use content-derived cache identities, while Inbox/Entry Detail asset reachability is narrowed to authentic supported render/request seams so unrelated pages and inert shortcode text do not receive admitted presentation assets.

### Fixed

- Failed admitted `pgr_jalali_date` controls now receive a fail-closed programmatic association to Gravity Forms' existing validation-message node while preserving ordinary help/description relationships and native validation ownership.
- Release ZIP smoke now derives the local wp-cli server bind host and port from the validated `GPP_RELEASE_BASE_URL`, preventing configured post-publication endpoints such as `http://127.0.0.1:8091` from drifting from the actual server endpoint.

### Upgrade notes

- Browsers/workstations carrying pre-migration persisted Gravity Flow / AG Grid Inbox state may require one manual site-data reset after upgrading to this Host-aligned Inbox. This is a one-time migration allowance; normal Search, Search clearing, browser close/reopen and later visits remain host-owned and are expected to stay stable without repeated resets. GPP does not introduce a parallel Grid-state migration/store to avoid that reset.

## [0.2.0] - 2026-09-20

### Added

- Explicit owner-facing semantics for the existing per-form GPP presentation `enabled` switch, preserving profile configuration while OFF and adding a non-blocking exact-token warning when `srwf-registration-theme` indicates a potential Gravity Theme Builder overlap.
- Explicit production adoption for the shipped SRWF Gravity Flow Inbox profile, reusing the existing EnvironmentBindingSet and conflict-safe VisualPackageLifecycle rather than introducing a second mapping or activation authority.
- Source/version-bound Inbox runtime availability qualification for mapped Gravity Forms fields, authentic `date_created` entry metadata, and Gravity Flow's current-step API, with authorization deliberately left to Gravity Flow on every request.
- Frontend reachability for the existing manual `به‌روزرسانی کارهای من` recovery control on the supported Gravity Flow Inbox, retaining normal same-page reload behavior and native Live Refresh ownership.
- Authentic WU21 PR4 qualification for explicit setup, semantic derivation, mixed-readiness fallback, frontend manual refresh, native search/sort/paging/navigation/Live Refresh preservation, responsive sizing, and Owner A/B evidence capture.
- Production SRWF operations profile package at `profiles/srwf/operations/operations-package-v1.json`, covering the `gravity_flow.inbox`, `gravity_flow.entry_detail`, and `print.dossier` surfaces and shipped in the installable ZIP.
- Bounded operations setup path in Gravity Forms plugin settings that installs the shipped operations package, adopts the Print presentation profile, and creates the environment binding context for one explicitly selected form.
- Compare-and-set visual activation (`VisualPackageLifecycle::activateIfCurrent()`), so an unattended setup path cannot replace a different existing surface activation.
- Environment binding-set schema `1.1.0`, an additive revision whose only change is an optional `print_option_map` on a `print_mapping` runtime claim, letting an environment declare what its own Gravity Forms raw choice values mean for the canonical Print option vocabulary.
- Explicit Print option confirmation (`BindingRepairService::confirmPrintOption()`), now managed beside the bound semantic row. An administrator states what one real host choice value means for one canonical Print option, and the value must already exist in the bound field's own choice list.
- Row-oriented Mapping & Binding Health controls for admitted Gravity Forms-backed semantics, with one exact field selector and explicit Apply action per semantic slot.
- First-class explicit unmap (`BindingRepairService::unmapField()`), producing a new immutable binding-set version with the selected slot `UNBOUND`, its source/evidence cleared, unrelated mappings preserved, and source-tied runtime proof invalidated.
- Explicit per-canonical-option `Not confirmed` handling for Print choice proof without changing the bound host field.
- Configuration-readiness projection in plugin settings, reported strictly as configuration facts and never as a claim that any user may print.
- Per-asset Print asset integrity reporting that distinguishes a missing required asset from one whose bytes no longer match the declared release identity.
- Automated coverage for the operator setup path, seed semantics, activation-conflict handling, rerun preservation, stale Print-proof invalidation, raw-versus-display reads, canonical choice mapping, and the two-page composition.
- Authentic disposable WordPress admin-browser qualification for row-level stale-binding repair, fresh immutable-version rollback availability, and post-rollback health re-evaluation through the real Gravity Forms Add-On settings form.
- Behavioral Production Reachability qualification from the canonical built ZIP through a real WordPress/Gravity Forms/Gravity Flow runtime, authentic operator setup, mapping repair, setup rerun preservation, and production-path runtime resolution without fixture-provisioned GPP state.
- Authentic Inbox production hardening: explicit setup reachability, human-readable Gravity Forms display values, authoritative photo resolution, fail-closed mixed-readiness behavior, content-derived stylesheet cache identities, and retained native Gravity Flow search, sorting, paging, navigation and Live Refresh ownership.
- Full Width Inbox composition with a soft neutral page canvas, centered bounded content axis, semantic `کارهای من` heading/helper, authentic host controls, responsive two-column/one-column card layout, and clearer native AG Grid pagination without introducing a second pager.
- Authentic Entry Detail production reachability and setup qualification against Gravity Forms `3.1.1.1` / Gravity Flow `3.1.0`, including current-step/status sources, read-only review admission, action eligibility separation, runtime decision evidence, and fail-closed native fallback.
- Entry Detail mapping workflow over the existing authoritative EnvironmentBindingSet lifecycle, allowing active-profile field-backed semantics to be reviewed and repaired together without hard-coded target field IDs or a second mapping store.
- Entry Detail resilience hardening for Gravity Flow field visibility, Gravity Forms display formatting, read-only viewer handling, per-semantic degradation, native action ownership, and privacy-safe diagnostic state.
- Owner-approved read-only Entry Detail Review architecture: one semantic GPP dossier, scoped suppression of the duplicate native read-only field table, native Gravity Flow workflow/status/action controls, and native User Input/editor fallback without structural JavaScript dependency.
- Reversible Entry Detail visual variants through the existing VisualPackageLifecycle: the accepted Current / Safe presentation remains selectable while Full Width is a separate presentation identity with no workflow or binding authority change.
- Full Width workflow-panel presentation markup for `اقدام شما`, bounded guidance, authentic current-stage facts, and a Gravity Flow ownership footer while preserving the original native Note field and Approval controls.
- Full Width native Timeline presentation using the authentic Gravity Flow history nodes, with RTL event-card/rail/metadata geometry and responsive reflow while preserving native event order, actor, timestamp and source content.
- Bounded semantic Timeline presentation for proven Approval, workflow-transition and system events, including Persian title/subtitle hierarchy and semantic color/icon reinforcement; unmatched events remain neutral and native rather than being guessed from arbitrary visible text.
- Entry Detail Print utility UX with a semantic `چاپ پرونده` control, immediate truthful `در حال آماده‌سازی چاپ…` Busy feedback, duplicate-activation guard, accessible live/busy state, reduced-motion support, and bounded recovery while Gravity Flow retains fresh Print authorization and actual Print invocation.

### Changed

- `workflow.due_at` remains in the SRWF Inbox semantic catalogue but is optional for Card Mode readiness; absent/unproven Due never fabricates a deadline and never makes an otherwise-ready row unready.
- Inbox typography and content-relative spacing use `rem` while the WordPress `782px` breakpoint, avatar/media crop dimensions, AG Grid host-sensitive dimensions, 1px borders/accessibility pattern, and existing radii remain unchanged.
- Inbox Full Width composition now bounds content to a centered responsive axis while the surrounding canvas remains full-width; the pinned Gravity Flow runtime continues to own AG Grid state, and AG Grid `25.2.0` native paging is preserved because that bundled version does not expose the newer `pageNumbers` panel capability.
- WU21 no longer uses a test-only semantic Inbox adapter to create Card data; fixtures now reach positive Inbox state through Operations setup, normal binding repair, explicit Inbox setup, and the production presentation adapter, while the MU-plugin remains diagnostics-only for native polling transport.
- Mapping & Binding Health now uses stable semantic slot keys as row identity and keeps the global control for explicit immutable-version rollback only; ordinary field mapping and unmapping are performed on the exact row being changed.
- Direct-field selectors show the live Gravity Forms Field ID, label, and field type without label guessing or compatibility heuristics; an unchanged exact mapping is a service-level no-op rather than an unnecessary new binding version.
- Derived semantics such as `student.full_name` and host-managed/non-field Gravity Flow semantics are shown as such instead of being offered the arbitrary Gravity Forms field inventory.
- Print choice mapping is shown beside an eligible bound choice semantic, using canonical option identities from the existing Print contract and real raw/text choices from the authoritative Gravity Forms field definition; unchanged confirmations are no-ops.
- SRWF dossier Print typography now selects the admitted `Vazir` family first and reuses the existing Vazir plugin's self-hosted delivery through Gravity Flow's Print stylesheet seam; GPP still owns no font binaries or independent font loader.
- `student.full_name` is now derived read-only from the separately bound `student.first_name` and `student.last_name` slots, matching the authoritative binding matrix. A derived slot can no longer be read as a direct host source, and an unresolved component leaves the field blank instead of printing a half-composed identity.
- `BoundHostValueReader` exposes separate `readRaw()` and `readDisplay()` entry points instead of one ambiguous `read()`. Print option selection compares authoritative raw host values; presentation text uses the host display label.
- `BoundHostValueReader` now passes Gravity Forms' `get_value_entry_detail()` arguments in their documented positions; the entry array was previously passed where the currency code belongs.
- Print option selection is driven by the active binding set's declared option map rather than raw choice values assumed by the adapter.
- Print setup and model-resolution failures report distinct reasons (`print_surface_not_activated`, `activated_package_unresolved`, `semantic_package_unusable`, `required_asset_missing`, `required_asset_modified`, `runtime_exception`) instead of collapsing into `profile_not_active`.
- Explicit binding repair or unmap also drops a Print option map that described the previous source's raw values, alongside the runtime proof it invalidates.
- Inbox and Entry Detail presentation assets use content-derived cache identities where needed so installing new plugin bytes cannot silently retain stale visual CSS under an unchanged development plugin version.
- Entry Detail now separates page-fatal structural admission from per-semantic completeness: ordinary unmapped, stale or mapped-empty facts degrade locally instead of suppressing the whole dossier, while Gravity Flow-hidden facts remain host-governed and omitted.
- Entry Detail presentation is primarily read-only during Review; editing/correction remains a native Gravity Flow concern, with native workflow controls, authorization, validation, transition state and history preserved as host authority.
- Full Width Entry Detail remains presentation-only and keeps Current / Safe as the reversible rollback path; small server-rendered semantic markup is admitted only in bounded presentation seams and does not create workflow state or a second source of truth.
- Timeline semantic styling follows proven event evidence rather than decorative color assignment: Approval uses success semantics, transitions use informational semantics, system events remain neutral, and unknown/unproven event meaning stays neutral.
- The per-form Gravity Forms presentation switch now cleanly supports GTB coexistence: disabling GPP form presentation leaves Inbox, Entry Detail, Print, mappings and diagnostics active.

## [0.1.0] - 2026-09-15

### Added

- Generic product architecture for Gravity Presentation Profiles.
- SRWF defined as the first major profile family rather than the identity of the core plugin.
- Repository agent contract and governance scaffolding.
- Source-versus-distribution release boundary.
- Initial CI/repository guardrails and documentation structure.
- Admitted external UX/accessibility baseline for SRWF Public Registration.
- Owner-approved SRWF Public Registration Visual/UX Contract v1.0.0.
- SRWF Public Registration visual reference manifest with runtime-validation gates.
- Evidence-synthesis review and owner canonicalization closure record.
- Dependency-free visual-governance validator and mutation controls for contract determinism and visual-reference provenance.
- Bounded generic core bootstrap for `WU-GPP-CORE-BOOTSTRAP-01`, including Gravity Forms Add-On integration, per-form profile state, deterministic resolution, conditional assets, and automated tests.
- Portable visual-profile package schema 1.1 with selected-surface support and controlled declarative Gravity Forms presentation preferences.
- Lifecycle-backed declarative package import/validation and immutable package/version activation behavior.
- Native Gravity Flow Inbox presentation with fail-closed semantic-binding readiness and host-owned search, sorting, pagination, navigation, and Live Refresh preserved.
- Native Gravity Flow Entry Detail dossier presentation and direct two-page A4 Print Dossier presentation on existing Gravity Flow authority seams.
- Mapping & Binding Health management with explicit immutable repair/rollback and stale-action concurrency protection.
- Local runtime decision traces, bounded diagnostics, sanitized support-bundle download, and authentic admin-runtime evidence.
- Manual native Inbox reload fallback `به‌روزرسانی کارهای من` without a second polling/refresh subsystem.
- Fixed offline General LLM Authoring Prompt V1 with local copy/download and existing package-import lifecycle reuse.
- Automated Production Release System V1 dry-run, canonical ZIP builder/validator, exact-ZIP smoke path, release identity controls, and Owner-facing release operation documentation.
- `GPL-2.0-or-later` repository/plugin licensing, with the standard GNU GPL v2 text included in the canonical installable ZIP.
- Materialized release compatibility authority for WordPress `6.8.3`, PHP `8.2`, Gravity Forms `3.1.1.1`, and Gravity Flow `3.1.0` minimums.

### Changed

- Closed SRWF Registration visual choices at `16px` mobile padding, below-input help text, below-input field validation messages, `#8690A1` control border, and a white desktop outer form surface.
- Reclassified approximate implementation-driving typography, focus-ring, spacing, shadow, and desktop-pairing observations as explicit `NON_NORMATIVE_REFERENCE` or `NOT_PROVEN` states instead of implicit canonical values.
- Added explicit fail-closed provenance state to every current visual reference; external visual material cannot independently establish canonical numeric rules without admitted evidence.
- Repository CI can now be dispatched against an exact release-candidate branch so production release qualification reuses the same repository guardrails and DB advisory-lock contracts.
- Release-facing status now records the resolved personal/private-use context, license, compatibility floors, and Owner-approved first production version `0.1.0` while normal source remains `0.0.0-dev` and actual publication remains a separate explicit Owner action.
- Release dry-run and contract/mutation tests now prove the resolved prerequisite state, WordPress/PHP metadata synchronization, LICENSE packaging/byte identity, and the existing negative fail-closed cases without creating a production candidate, tag, or GitHub Release.
