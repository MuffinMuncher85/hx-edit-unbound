# Synthetic Floor firmware fixtures

These fixtures are generated from the public behaviour documented in
`specs/002-firmware-feature-parity/` and from redacted protocol captures. They never contain private captures,
credentials, firmware images or player settings.

Profiles cover: no capture store, a Full-only store, a store with every capture kind, an unsupported store format,
valid and malformed settings tables, metronome support, and Helix LT's limited capability profile. Tests may make the
profiles fail partway through a write to exercise unknown outcomes. They must use an isolated temporary directory and
must not connect to a real Floor.

`manifest.json` records the profile name and the documented feature it exercises. Add a new profile whenever a
protocol fixture expresses a new firmware shape.
