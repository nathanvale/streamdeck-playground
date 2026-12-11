# deck-kit

The Stream Deck library inside streamdeck-playground: the Deck core, its typed contract and test fakes, and the words for the device and its gestures. Wiki Deck's own words (people, lights, data) live in the repository root `GLOSSARY.md`; see `GLOSSARY-MAP.md`.

## The device

**Stream Deck +**:
The owner's Stream Deck model with eight keys, four **Dial** controls and one **Touch strip**.
_Avoid_: Stream Deck Plus, SD+, the deck (ambiguous: also the virtual MCP Deck and the Pedal)

**Key**:
One of the eight pressable buttons on the **Stream Deck +**, each showing an image and a title.
_Avoid_: button, tile, keypad (the SDK's controller name)

**Dial**:
One of the four rotating, pressable controls below the **Touch strip**.
_Avoid_: knob (the owner's spoken word; same concept), encoder (the SDK's controller name), rotary

**Touch strip**:
The touch screen above the four **Dial** controls, made of four **Strip segment** parts.
_Avoid_: LCD, touch bar, infobar, screen

**Strip segment**:
The part of the **Touch strip** directly above one **Dial**, which belongs to that dial's action.
Part of the **Touch strip**.
_Avoid_: dial screen, feedback area, canvas

## Gestures

**Turn**:
Rotating a **Dial**; one turn reports a signed number of **Click** steps, clockwise positive.
See also **Click**.
_Avoid_: rotate event, scroll, spin (a fast turn is still a turn)

**Click**:
One detent of a **Dial**: the smallest step a **Turn** can make.
Part of a **Turn**.
_Avoid_: tick (the SDK's field name), notch, delta (the signed total of a turn, not one step)

**Dial press**:
Pushing a **Dial** in and releasing it.
_Avoid_: push, click (means one detent here), dial down

**Strip tap**:
A short touch on a **Strip segment**.
See also **Long touch**.
_Avoid_: touch, tap (unqualified)

**Long touch**:
A touch on a **Strip segment** held past the app's hold time.
See also **Strip tap**.
_Avoid_: hold, long press (a key gesture)

**Key press**:
Pushing a **Key** and releasing it before the **Key hold time**.
See also **Key hold**.
_Avoid_: click (means one detent here), tap (a strip gesture)

**Key hold**:
Pushing a **Key** and keeping it down for at least the **Key hold time**.
See also **Key press**.
_Avoid_: long press, long touch (a strip gesture)

**Key hold time**:
How long a **Key** must stay down to count as a **Key hold**. Distinct from the Stream Deck app's own hold time for a **Long touch**.
_Avoid_: hold time (unqualified), long-press delay

**Pressed turn**:
A **Turn** made while the **Dial** is pushed in.
A kind of **Turn**.
_Avoid_: push-turn, fine turn

## Placement

**Placed copy**:
One instance of a Stream Deck action on one **Key** or **Dial** of one **Page**. Copies on other pages still exist while off screen.
_Avoid_: instance, context (the SDK's word), action (unqualified)

**Page**:
One screen of **Key** and **Dial** assignments inside a Stream Deck profile; the owner swipes between pages.
_Avoid_: profile (the whole set), layer (the MCP's word), screen

**Page number**:
Which **Page** of a Stream Deck profile, counted from 1 the way the owner counts them: the first **Page** is page 1.
_Avoid_: index, page index, zero-based page

## The Deck core

**Deck core**:
The module every **Placed copy** runs through: it reads and sends for each **Connector**, keeps **Shared state** and each **Copy view**, turns gestures into **Intents**, and draws every card.
_Avoid_: engine (unqualified), framework, runtime

**Key engine**:
The piece of the **Deck core** that turns key down and key up into a **Key press** or a **Key hold**.
Part of the **Deck core**.
_Avoid_: button engine

**Dial engine**:
The piece of the **Deck core** that turns **Dial** and **Strip segment** input into **Turn**, **Pressed turn**, **Dial press**, **Strip tap** and **Long touch**.
Part of the **Deck core**. Replaces Wiki Deck's earlier module of the same name, whose reading, sending and drawing moved into the **Deck core**.
_Avoid_: dial manager, dial runtime

**Screen engine**:
The piece of the **Deck core** that draws **Key cards** and **Strip cards**, one draw at a time, skipping a card that has not changed.
Part of the **Deck core**.
_Avoid_: renderer, display manager

**Connector**:
An adapter for one outside thing: how it is read (polled, or watched for each change), whether it can be sent a change, and how long its reading lingers.
See also **Recipe**. Replaces Wiki Deck's earlier Connector, whose gestures and card moved into the **Recipe**.
_Avoid_: driver, provider, plugin (refers to the Stream Deck plugin)

**Recipe**:
How one kind of **Placed copy** uses a **Connector**: which **Piece** fills each **Slot**, and how its card looks. A **Key recipe** or a **Dial recipe**.
See also **Connector**.
_Avoid_: control (the owner's casual word for a placed action), handler, widget

**Key recipe**:
A **Recipe** for a **Key**: press, hold, card and **Copy view**.
A kind of **Recipe**.

**Dial recipe**:
A **Recipe** for a **Dial**: turn, pressed turn, press, strip tap, long touch, card, **Copy view** and **Hints**.
A kind of **Recipe**.

**Slot**:
One named place in a **Recipe**, such as press, hold, turn or card.
Part of a **Recipe**.
_Avoid_: hook, callback, handler

**Piece**:
A small, named building block that fills a **Slot** and is used by two or more **Recipes**.
_Avoid_: part (reads as the "Part of" relation), helper, util, combinator

**Pieces catalogue**:
The list of shared **Piece** exports in `packages/deck-kit/pieces/` and their matching rows in the `deck-design` skill's `situations.md`.
_Avoid_: registry, piece list

**Intent**:
What a **Slot** asks the **Deck core** to do: nothing, send a change, change the **Copy view**, open a link, flash a **Signal**, or jump to a **Page**.
_Avoid_: action (a Stream Deck action), command, effect

**Shared state**:
The latest reading of one **Connector**, the same for every **Placed copy** that uses it.
See also **Copy view**.
_Avoid_: global state, store

**Copy view**:
What one **Placed copy** remembers for itself, saved in that copy's Stream Deck settings.
See also **Shared state**.
_Avoid_: selection, local state, settings (unqualified)

**Plug**:
The pairing of a Stream Deck action id with one **Connector** and one **Recipe**, checked so the **Recipe** fits the **Connector**.
_Avoid_: registration, binding

**Linger**:
How long a **Connector** keeps reading after its last **Placed copy** leaves the screen, so a swipe back shows a current card.
_Avoid_: cache, keep-alive

**Send quiet period**:
How long the **Dial engine** waits after the last **Click** of a **Turn** before sending the gathered target state through a **Connector**.
See also **Send interval**.
_Avoid_: debounce, quiet time, settle delay

**Send interval**:
The longest time the **Dial engine** waits from the first gathered **Click** before sending the gathered target state through a **Connector**, even while **Click** steps keep arriving.
See also **Send quiet period**.
_Avoid_: throttle, bucket, cadence, interval (unqualified: also the read refresh interval)

**Send queue**:
The per-**Connector** ordering in the **Deck core** that keeps at most one send in flight, replaces any waiting target with the latest target, shows the target at once, and restores the last real state on a refused or unknown send.
Part of the **Deck core**.
_Avoid_: write buffer, command queue

**Surface**:
Everything the **Deck core** may ask of Stream Deck: draw a card, flash a **Signal**, save a **Copy view**, set **Hints**, jump to a **Page**.
_Avoid_: UI, SDK wrapper

## What they show

**Key card**:
What a **Key** shows: one image.
_Avoid_: face, icon, tile

**Strip card**:
What a **Strip segment** shows.
_Avoid_: feedback (the SDK's word), face, tile

**Stale card**:
A **Key card** or **Strip card** still showing the last good values after its **Connector** failed to read twice in a row, marked as offline.
See also **Offline card**.
_Avoid_: error state, broken, cached view

**Offline card**:
A **Key card** or **Strip card** shown when a **Connector** has failed to read twice in a row and has never read successfully, so there are no values to show.
See also **Stale card**.
_Avoid_: error card, empty card

**Signal**:
A brief tick or warning mark the Stream Deck app flashes on a **Placed copy**: tick after a change landed, warning after one failed.
_Avoid_: toast, alert (unqualified)

**Hints**:
The words the Stream Deck app shows for what a **Dial recipe**'s **Turn**, **Dial press** and touch do.
_Avoid_: tooltip, trigger description

## Diagnostics

**Deck log**:
The log the **Deck core** writes for every read, send, **Stale card** change, failed draw and caught failure, one line per event, carrying ids, codes, counts and times only.
_Avoid_: telemetry, observability (the activity, not the log), plugin log (the whole Stream Deck plugin log file the Deck log is written into)

**Call trace**:
What an outside thing reported about one failed read or send: its **Cause code** and, when it kept a record, its **Diagnostics key**; or that it never answered.
Part of a **Deck log** line for a failed read or send.
_Avoid_: kernel trace (deck-kit names no kernel), stack trace, error

**Cause code**:
The stable code an outside thing gives for why a call ended as it did.
Part of a **Call trace**.
_Avoid_: error code, reason

**Diagnostics key**:
The key that names one outside run's diagnostics record, so a **Deck log** line can be joined to it.
Part of a **Call trace**.
_Avoid_: run id, correlation id, log id

**Reading freshness**:
Whether a **Connector**'s **Shared state** comes from a recent good read (fresh) or has failed twice in a row (stale). A stale reading shows a **Stale card**.
See also **Stale card**.
_Avoid_: freshness (unqualified), health
