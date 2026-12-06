# Situations

Find the row for what you want the control to do. Every export of deck-kit's `pieces/` has exactly one row; the catalogue test fails when one is missing.

| You want | Reach for | Fills |
| --- | --- | --- |
| Do nothing on a gesture | `ignore` | `press`, `hold`, `turn`, `pressedTurn`, `tap`, `longTouch` |
| Open a **Note link** from state and view | `openLink(linkOf)` | `press`, `hold`, `tap`, `longTouch` |
| Show unread, Offline, fresh and Stale cards | `withStale({ fresh, unread, offline, markStale })` | `card` |
| Remember one item by name in Stream Deck settings | `rememberByName(settingKey)` | `view` |
| Keep no per-copy view | `noView` | `view` |
| Build a **Strip card** from a layout and key-value pairs | `textStripCard(layout, values)` | `card` |
| Switch between two Intents on a **Shared state** check | `toggle(isOn, off, on)` | `press`, `hold`, `tap`, `longTouch` |
| Build a **Key card** from a title, detail and optional offline mark | `textKeyCard({ title, detail, mark })` | `card` |
| Brand raw SVG markup as a **Key card** image | `svgKeyImage(markup)` | `card` |
