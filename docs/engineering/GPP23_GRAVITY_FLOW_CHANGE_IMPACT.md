# GPP-23: Gravity Flow change-impact review

Use this development-only command when a new Gravity Flow ZIP becomes available. It does not install plugins, execute host code, run a qualification, change release gates or admit an upstream version.

## Run

From the GPP checkout, with Node.js 22+ and Python 3 (standard library only):

```sh
node scripts/gravity-flow-impact.mjs --compare /path/to/old.zip /path/to/new.zip > flow-impact.json
node scripts/gravity-flow-impact.mjs --inventory .
node scripts/gravity-flow-impact.mjs get_inbox_entries get_status
node --test scripts/gravity-flow-impact.test.mjs
```

The first command compares the actual ZIP bytes and every regular member under `gravityflow/`, without extracting it. Use lawfully obtained, project-approved packages. It checks the package layout/header, rejects unsafe members, records SHA-256 identities, detects added/removed/changed files, and reports literal/path hints for GPP consumers. A header version is not proof of publisher origin. `GPP_IMPACT_PYTHON` can name a different Python executable if required. The optional `--repo <checkout>` selects the GPP tree to scan; otherwise the enclosing repository is used when available. Run from an identified clean checkout for attributable evidence.

## Consume the result

- `change_summary` and `changed_files`: exact content changes (not ZIP metadata changes). Each changed file includes before/after hashes, signal presence/count changes, path hints and shared-path status. A literal in a changed file does not establish that the corresponding function changed; equal literal counts do not establish unchanged semantics.
- `prioritized_contracts` and `test_plan`: start review at direct literal/path hints; each contract names GPP consumers, required behavior, native fallback, existing test files and relevant standard workflows. Deduplicated test pointers are **NOT_RUN**, not automatic execution instructions. Review each existing oracle and pinned fixture before consuming it on another host. In particular WU21 second-actor parity needs the accepted repair and actual runtime proof; the standard Atomic consumer is separate from the terminated Alternate P1-C method.
- `unmapped_changes`, shared paths and `coverage.unmapped`, `coverage.unreviewed`, `coverage.missing_refs`, `coverage.unscanned`: explicit review obligations, not safe exclusions. The inventory scans named source roots and text extensions for lexical candidates and named indirect consumers; it is not a PHP/JS call graph. `source_fingerprint` describes scanned file bytes, not the Git tree. `outside_extensions` identifies other regular files not text-scanned. Do not equate catalog membership or reference existence with completeness of real consumer coverage.

All relevant contracts remain in review scope for any content delta. No mandatory qualification can be skipped based on this report. Even identical file content is not a new compatibility verdict. Only actual authorized behavioral tests on identified packages/hosts can qualify the affected capabilities. Preserve host ownership and safe native fallback. Do not revive Alternate P1-C or Gate Integration, or initiate a workflow that is not independently admissible.

## Evidence boundary

The tool is deterministic and read-only with respect to inputs. It compares all package files by SHA-256 and uses bounded ZIP processing (128 MiB compressed archive, 512 MiB total declared uncompressed bytes, 32 MiB/member, 20,000 members). Invalid input returns exit code 2, not a successful empty comparison. Output contains paths, hashes, sizes and catalog signal names, not upstream source bodies. Do not commit vendor archives or raw restricted material. The JSON is a review aid, never release evidence of actual host behavior.
