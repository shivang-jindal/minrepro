# Changelog

All notable changes to `minrepro` are documented here. Format: Keep a Changelog; versioning: SemVer.

## [Unreleased]

### Fixed

- CLI long flags now accept `--flag=value` as well as `--flag value`, and unknown flags are usage errors (exit 2) instead of being silently stored as booleans (`--bogus` used to be ignored). A bare `--` still ends flag parsing.
- `minrepro verify` turns a malformed `repro.json` (invalid JSON, a non-object root, or non-string `files.script`/`files.input`) into a clean usage error (exit 2) instead of an uncaught `SyntaxError`/`TypeError`.
- Numeric flags are validated as positive integers: a fractional count such as `--runs 2.5` or `--calibration 2.5` was accepted (and 2.5 runs executed 3 times) and is now a usage error (exit 2). Probe budgets and timeouts in `run`, `verify` and `bisect` get the same check.
- `bisect --oracle` no longer destroys the run artifact it consumes: bisect artifacts now default to a sibling `<oracle>-bisect/` directory (explicit `--out` still honored), and carry over the run's signature, calibration, minimized env, and minimized script/input so the output directory stays self-contained and `minrepro verify`-able. Previously the bisect write overwrote `report.md`/`repro.json` in place (signature -> null, extraEnv lost), after which `verify` could only report 0/N.
- Single-commit bisect ranges now report honestly: the culprit result carries a message and `verified: {runs: 1, total: 1}` instead of no message and `{runs: 0}` (which rendered "verified at 0/undefined probes" and `minrepro bisect: undefined`).
- Shell-template `{input}` substitution is quote-aware: a placeholder already inside quotes (`"{input}"`, `'{input}'`) receives the raw path instead of a second layer of quotes (`""<path>""` split into two argv entries and failed with ENOENT whenever the probe input path contained spaces). Bare placeholders are quoted as before; POSIX double-quoted contexts escape `$`, `"`, backtick, and backslash.

## [0.1.0] - 2026-12-04

### Added

- Initial public release: Turn a flaky bug report into a minimal, deterministic reproduction. Zero-dependency Node CLI.
- 97 tests covering the CLI, core logic, invalid input and cross-platform paths.
- CI matrix (Node 20/22/24), CONTRIBUTING.md, SECURITY.md with a direct security contact.
- Zero runtime dependencies; Node >= 20; Apache-2.0 licensed.
