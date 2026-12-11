# Writing a Connector

A Connector says how one outside thing is read and written. It carries `id` (`ConnectorId`), `read`, `write` and `linger` (`Milliseconds`), and holds no Stream Deck code.

- `read`: `poll` with `fetch` and `every`. `watch` (the Live feed) is typed but refused by the Deck core until the Live feed spec lands.
- `write`: `readOnly`, or `sends` with `send(target)` returning `landed`, `refused` or `unknown`. Send a whole target state, never a step.
- Expected failures come back as values: `fetch` returns `ConnectorResult` with a `ConnectorFailureKind`, `send` returns `SendOutcome`, and both carry a `CallTrace` (always settle within the Connector's own time limit, cap output, and never reject). Throw only for bugs.
- Run outside programs through an injected runner, so tests use a fake.
- Secrets stay in the outside program. A Connector never sees a token.
