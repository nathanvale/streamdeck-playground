# Wiki Deck

The Stream Deck plugin in streamdeck-playground that puts the owner's waiting decisions and key people on his Stream Deck +, reading every value from a local command so the plugin itself holds no personal data.

The device, gesture and library words (**Key**, **Dial**, **Turn**, **Connector**, **Recipe**, **Stale card** and the rest) live in `packages/deck-kit/GLOSSARY.md`; `GLOSSARY-MAP.md` says which glossary owns what.

## Actions

**Wiki Deck profile**:
The Stream Deck profile that holds the Wiki Deck actions, kept apart from the owner's other profiles. Its pages are deck-kit **Page** entries.
_Avoid_: page, layout, Wiki Deck (the plugin)

**Deck action**:
A Wiki Deck behaviour the owner places on one **Key** or **Dial**; each placed copy keeps its own state. A **Deck action** is built from a deck-kit **Recipe** and **Connector** joined by a **Plug**.
_Avoid_: button, control, widget, action (unqualified: also a Stream Deck built-in)

**Waiting-on-me key**:
A **Deck action** on a **Key** that shows how many **Waiting decision** items the **Waiting list** holds and opens the oldest one on press.
A kind of **Deck action**.
_Avoid_: inbox key, todo key, notifications

**Person key**:
A **Deck action** on a **Key** showing the **Current person**; a **Key press** opens their **Note link**, a **Key hold** moves to the next person.
A kind of **Deck action**.
_Avoid_: people key, contact key, person button

**People dial**:
A **Deck action** on a **Dial** that steps through the **People roster**, one **Person card** per position.
A kind of **Deck action**.
_Avoid_: people knob, contacts dial, person picker

**Brightness step**:
The fixed percentage change applied per **Click** of a **Turn** on the **Light dial**, starting at 5 percent and clamped between 1 and 100 percent.
_Avoid_: dim increment, step delta, tick size

**Light dial**:
A **Deck action** on a **Dial** that brightens and dims the **Room lights** by one **Brightness step** per **Click**, showing the room name, level, and bar or "Off" on its **Strip segment**.
A kind of **Deck action**.
_Avoid_: light knob, dimmer dial, brightness control

**Light key**:
A **Deck action** on a **Key** that switches the **Room lights** off, or back on as they were.
A kind of **Deck action**.
_Avoid_: light button, light switch, lamp key

**Room lights**:
The non-empty list of Home Assistant `light.` entity ids configured in the local setting for the **Light dial** to read and change together.
_Avoid_: bulbs, lamps, room group

**AC dial**:
A **Deck action** on a **Dial** that switches the **Air conditioner** between cooling and off on a **Dial press** and changes its **Target temperature** by one **Temperature step** per **Click**, showing the room name, temperature and bar or "Off" on its **Strip segment**.
A kind of **Deck action**.
_Avoid_: climate dial, thermostat dial, AC knob

**Air conditioner**:
The single Home Assistant `climate.` entity id configured in the local setting for the **AC dial** to read and change.
_Avoid_: AC unit, HVAC, climate device

**Target temperature**:
The desired cooling temperature in degrees Celsius sent to the **Air conditioner**, clamped from 16 degrees up to the entity's maximum temperature.
_Avoid_: setpoint, desired temp, target temp

**Temperature step**:
The temperature change applied per **Click** of a **Turn** on the **AC dial**, taken from the entity's `target_temp_step` attribute or 1 degree when absent.
_Avoid_: temp increment, degree step, tick size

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
The person a **People dial** or **Person key** copy shows now, remembered by name so the copy stays on that person when the **People roster** changes.
A kind of deck-kit **Copy view**.
_Avoid_: index, selection, cursor

**Person card**:
What the **People dial**'s **Strip segment** shows for the **Current person**: first name, position in the **People roster**, and that person's next plan.
A kind of deck-kit **Strip card**; the plan comes from the person's **Next time** (owned by the agent-wiki-core relationship glossary).
_Avoid_: feedback, tile, preview

## Data

**Feed**:
The one local command a deck-kit **Connector** runs to get Wiki Deck values; the only place Wiki Deck reads personal data.
_Avoid_: data source, provider, poller, API

**Note link**:
The `obsidian://` address a **Dial press** or **Strip tap** opens for the **Current person**'s note.
_Avoid_: deep link, URI, URL (unqualified)

<!-- BEGIN:agent-repo-template-glossary -->

## Template words

Bootstrap wrote these words, and the Template upgrade rewrites them; a check refuses a hand edit inside this Marked block. Write this repository's own words above it.

**ADR**:
A decision record: one hard-to-reverse design decision and its trade-offs.

<!-- END:agent-repo-template-glossary -->
