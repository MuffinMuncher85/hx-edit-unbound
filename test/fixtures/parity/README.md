# Python-oracle parity fixtures

These fixtures preserve the Python reference output used to validate the TypeScript ports. They are
developer evidence, not runtime inputs. The standard Node and Python gates do not run the legacy
oracle.

- Source revision: `3ac8fbf108f17fe77bcb9ac2ba69bd12681fe874` (branch `experiment`, 2026-12-28)
- Regenerate with the local development environment:

```bash
.venv/bin/python test/fixtures/parity/generate.py
```

`generate.py` writes the IR/WAV bytes, library rules and TONE3000 rules from `lib/legacy/src`, and
copies the already-frozen `.hlx`, session and Floor status fixtures. The `.hlx` and
session fixtures retain their original generation note in `test/unit/fixtures/helix-synthetic.*` and
`session-demo-oracle.json`; they were created with the same Python reference before this feature.

The files are:

- `helix-synthetic.{bin,hlx}` and `helix-synthetic-plan.json`: Helix export/import and plan parity.
- `ir-wav-canonical.hex`: canonical device-IR WAV bytes.
- `library-rules.json`: NAM library names, instrument rules, icons, mode names and TONE names.
- `tone3000-rules.json`: callback validation, OAuth URLs, request encodings and display names.
- `session-catalog.json`, `session-demo-oracle.json`: session catalog and demo trace shapes.
- `floor_status_pr47*.jsonl`: representative Floor status event streams.

No test may read these fixtures by invoking Python. TypeScript behavior tests compare their output
to the checked-in JSON or bytes directly.
