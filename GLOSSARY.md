# Wiki Deck

The Stream Deck plugin in streamdeck-playground that puts the owner's waiting decisions and key people on his Stream Deck +, reading every value from a local command so the plugin itself holds no personal data.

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

## Actions

**Wiki Deck profile**:
The Stream Deck profile that holds the Wiki Deck actions, kept apart from the owner's other profiles.
_Avoid_: page, layout, Wiki Deck (the plugin)

**Deck action**:
A Wiki Deck behaviour the owner places on one **Key** or **Dial**; each placed copy keeps its own state.
_Avoid_: button, control, widget, action (unqualified: also a Stream Deck built-in)

**Waiting-on-me key**:
A **Deck action** on a **Key** that shows how many **Waiting decision** items the **Waiting list** holds and opens the oldest one on press.
A kind of **Deck action**.
_Avoid_: inbox key, todo key, notifications

**People dial**:
A **Deck action** on a **Dial** that steps through the **People roster**, one **Person card** per position.
A kind of **Deck action**.
_Avoid_: people knob, contacts dial, person picker

**Light dial**:
A **Deck action** on a **Dial** that brightens and dims the **Room lights** by one **Brightness step** per **Click**, showing the room name, level, and bar or "Off" on its **Strip segment**.
A kind of **Deck action**.
_Avoid_: light knob, dimmer dial, brightness control

**Room lights**:
The non-empty list of Home Assistant `light.` entity ids configured in the local setting for the **Light dial** to read and change together.
_Avoid_: bulbs, lamps, room group

**Brightness step**:
The fixed percentage change applied per **Click** of a **Turn** on the **Light dial**, starting at 5 percent and clamped between 1 and 100 percent.
_Avoid_: dim increment, step delta, tick size

**Dial engine**:
The module that runs every **Dial** copy's lifecycle, refresh schedule, **Stale card** tracking, render queue, and saved setting, delegating action-specific behaviour to a **Connector**.
See also **Connector**.
_Avoid_: dial manager, dial controller, dial runtime

**Connector**:
An adapter plugged into the **Dial engine** that defines one **Dial** action's state, **Feed** read, **Turn**, **Dial press**, **Strip tap**, card, and remembered value.
See also **Dial engine**.
_Avoid_: driver, plugin (refers to Wiki Deck itself), provider, handler

## What they show

**Waiting decision**:
A decision only the owner can make, raised by a coordinator and not yet answered.
Excludes items an agent can settle and items the owner has already answered.
_Avoid_: question, blocker, ask, pending item, todo

**Waiting list**:
The Super Coordinator's record of decisions raised for the owner; answered ones stay, marked with the time, and only the unanswered ones are **Waiting decision** items for the **Waiting-on-me key** to count.
_Avoid_: queue, inbox, waiting-on-Nathan notes (the prose list it replaces)

**People roster**:
The ordered set of key people the **People dial** steps through; it wraps from last to first.
_Avoid_: contacts, people list, address book (Google Contacts is a separate store)

**Current person**:
The person the **People dial** shows now, remembered by name so the dial stays on that person when the **People roster** changes.
_Avoid_: index, selection, cursor

**Person card**:
What a **Strip segment** shows for the **Current person**: first name, position in the **People roster**, and that person's next plan.
Shown in a **Strip segment**; the plan comes from the person's **Next time** (owned by the agent-wiki-core relationship glossary).
_Avoid_: feedback, tile, preview

**Stale card**:
A **Person card** or count still showing the last good values after its **Feed** has failed twice in a row, marked as offline.
_Avoid_: error state, broken, cached view

## Data

**Feed**:
The one local command a **Deck action** runs to get its values; the only place Wiki Deck reads personal data.
_Avoid_: data source, provider, poller, API

**Note link**:
The `obsidian://` address a **Dial press** or **Strip tap** opens for the **Current person**'s note.
_Avoid_: deep link, URI, URL (unqualified)
