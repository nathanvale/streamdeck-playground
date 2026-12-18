---
---

Kept three repository edits in template-owned files through the Template upgrade.

Template-owned edit: eslint.config.mjs keeps this repository's lint blocks for examples/, plugin/ and packages/, the Stream Deck plugin and deck-kit code the template does not render, so those folders stay under the same type, promise and process rules as src/; it also keeps the module-mocking exemption for tests/support/quiet-test-output.ts, the template's own test preload wrapper.
Template-owned edit: tests/support/test-run-folder.ts keeps this repository's cleanup of the preload's xdg-state folder on every exit path. The template's process-runner-only rule refuses its old process.exit, so each stop signal now removes the folder, removes its own listener and re-raises the signal once no other listener remains, as the template's stopLiveGroupsOnSignal does; the process still ends by that signal.
Template-owned edit: tests/add-on-start-up.test.ts builds the approval refusal contract from the file's own probe command instead of importing commands from src/commands.ts, because the test-only exports gate made this repository remove that export.
