# Host package staging

Host qualification needs Gravity Forms and Gravity Flow packages that must not be public. This is how they reach CI, and how to test another version.

## Path

1. `selected_packages` in `tests/fixtures/wu21-packages/manifest.json` records the exact packages.
2. `.github/actions/stage-host-packages` downloads them from private Google Drive storage into a fresh directory under `$RUNNER_TEMP`, checks size and SHA-256, runs the existing verifier and only then exports `GPP_HOST_PACKAGE_ROOT`.
3. `scripts/release/release-lib.sh` verifies the same identity again and installs the packages.
4. `tests/repro-evidence-lab/complete-host-installation.php` finishes host setup and records the installation wizards as completed. It does not set or imitate a license.

Package bytes are never cached or uploaded as artifacts. Fork pull requests have no secret, so their host qualification fails instead of being skipped.

## One-time setup

1. In Google Cloud, enable the Google Drive API and create a service account with a JSON key. It needs no project role.
2. Share each package file, or its private folder, with the service account address as **Viewer**. Do not use link sharing.
3. Save the JSON key as the repository Actions secret `GPP_HOST_PACKAGES_DRIVE_KEY`.

## Select or replace a version

Change only the manifest rows, in a pull request:

```json
{
  "id": "gravityflow",
  "version": "<Version header in gravityflow.php>",
  "filename": "gravityflow-<version>.zip",
  "classification": "PUBLISHER_DISTRIBUTION",
  "size_bytes": 0,
  "sha256": "<sha256 of the ZIP>",
  "provenance_ref": "<where the package was obtained>",
  "rights_ref": "<basis for using it here>",
  "source": { "kind": "google_drive", "file_id": "<Drive file ID>" }
}
```

`filename` is the name used in CI and need not match the name in Drive. The pull request then runs the unchanged qualification suites against that version. Merge it only when they pass.

An admitted package must be an unaltered publisher distribution. Matching a recorded hash proves which bytes ran, not that they are genuine. A package that forges license responses, embeds license keys or redirects updates is not admissible, whatever its hash.

The `print-utility-ux`, `wu10-entry-constrained-geometry`, `srwf-terminal-management-qualification` and `blocksy-free-inbox-smoke` workflows also install and test the `selected_packages` recorded in `manifest.json` (including on pull requests that change `tests/fixtures/wu21-packages/**`), though they remain supplementary pull-request workflows rather than among the seven release qualifications.
