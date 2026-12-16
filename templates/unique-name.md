# uniqueName(): names for data a test creates

You cannot read `utils/`, so this is everything you need. Use it for the name of anything the test creates (a workflow, a rule, a form entry), never for text the case itself gives.

- Import in a spec: `import { uniqueName } from '../../utils/unique-name';` (a spec in `tests/<area>/`). In a page object under `pages/<area>/`: `'../../utils/unique-name'`.
- Signature: `uniqueName(label?: string): string`. Call it with no argument or one short label. Do not pass a second argument.
- Result: `AUTO-<yyyyMMddHHmmssSSS>` in UTC, plus `-<label>` when a label is given. Example: `uniqueName('severity')` returns `AUTO-20301231235959123-severity`.
- Also exported: `AUTO_PREFIX`, the string `'AUTO-'`.
- The prefix lets a person find and remove leftovers on QA by hand. Never invent another prefix.
- Check the length limit of the field in `knowledge/ros-ui-notes.md` before adding a long label (the timestamp part is 22 characters including the prefix).
