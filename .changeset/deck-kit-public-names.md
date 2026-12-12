---
"streamdeck-playground": minor
"deck-kit": minor
---

Put deck-kit's entry points on the public surface the Names check judges, and rename its public names to the glossaries' words: `ConnectorErrorKind` and `errorKind` become `ConnectorFailureKind` and `failureKind` (the Deck log JSON field too), a brand failure's `reason` becomes `why`, and `DeckCorePorts.schedule` takes `run`. `PageIndex` and `pageIndex` become `PageNumber` and `pageNumber`, which count pages from 1 and refuse 0 and below.
