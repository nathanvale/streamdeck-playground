# People roster Feed

The People dial reads an ordered fictional roster through the repository CLI's `people --json` command.

## Sub-features

- Ordered roster: twelve fictional people, soonest Next time first, then names without a Next time.
- Missing roster: a domain refusal with exit code 3.
- Malformed roster: a domain refusal with exit code 3.

## How to get to it (user POV)

Run `bun run start people --json` from the repository.
Use `--roster-file` to read another fictional roster fixture.

## Driving it with verify-cli

Preconditions: dependencies are installed and the readiness check passes.

Run the installed kernel's `verify.ts` helper with these arguments:

1. `ready src/cli.ts`
2. `launch <run folder> src/cli.ts`
3. `drive <run folder> verify/scenarios/people.json`
4. `report <run folder>`
5. `cleanup <run folder>`
6. `report <run folder>`

The scenario expects four met steps. The report expects no owed stations.

## Gotchas

CLI proof does not prove Stream Deck activation or the Note link opening on hardware.
`tests/people.test.ts` also checks mixed-offset dates and malformed entries through the real CLI.
