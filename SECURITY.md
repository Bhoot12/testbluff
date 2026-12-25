# Security Policy

## Threat Model & Local-First Guarantees

`testbluff` is designed for local execution and CI pipelines with strict isolation invariants:

1. **Zero network egress**: `testbluff` makes zero outbound HTTP requests and requires zero API keys.
2. **Localhost-only Web Studio**: `testbluff studio` binds exclusively to `127.0.0.1` by default.
3. **Working-tree immutability**: Mutated files are written strictly into ephemeral directories under `os.tmpdir()/testbluff-*` and deleted in `finally` blocks.
4. **Safe HTML serialization**: Embedded report JSON in single-file HTML reports escapes `<`, `>`, `&`, U+2028, and U+2029 so arbitrary source code containing `</script>` or HTML tags cannot break out of script context.
5. **Process timeout containment**: Infinite-loop mutants are terminated with process-tree cleanup (`taskkill /T /F` on Windows, process-group `SIGKILL` on POSIX).

## Reporting a Vulnerability

Please open a private GitHub Security Advisory on `https://github.com/Bhoot12/testbluff/security/advisories/new` with reproduction steps. Do not open public issues for exploitable vulnerabilities.
