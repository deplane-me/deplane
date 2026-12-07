# The Board look, for Deplane Server

The Deplane iPhone app's Board look (deplane-ios `DESIGN.md`, after airport
signage and departure boards), on the Mac, given the parts the server's window needs.
Everything is in `App/Design`; every part is in the gallery (Debug builds:
`open deplane-server://gallery`, `?section=status`, `&appearance=light`; or
the snapshot hook's `&page=gallery&section=…`).

## Rules

1. **Use the system's parts wherever they fit.** `NavigationSplitView`
   with the system sidebar, the toolbar, `Form` with `.formStyle(.grouped)`,
   `Section` headers and footers, `LabeledContent`, `Toggle`, `Picker`,
   `TextField` and `SecureField`, `Table`, `List`, `Label`, `Gauge`,
   `ProgressView`, `ContentUnavailableView`, Swift Charts, the native
   `NSMenu`, and the system's button styles. Build a part only for what the
   board needs that the system doesn't have (a split-flap, a 30-day strip,
   a route line, a status tag).
2. **Glass is navigation only.** The sidebar and the toolbar are the
   system's Liquid Glass (full height with coloured icons on macOS 27, inset
   on 26), left as macOS draws them. Content is solid: board panels on the
   board's near-black (or paper). No glass card, no custom background on a button or
   the toolbar.
3. **It's a departures board, dark by default.** The Deplane Server window
   and the pairing window follow Settings › Appearance (`AppearanceSetting`:
   System, Light or Dark; Dark until it's changed, as the iPhone's board).
   It's set on each window (`NSWindow.appearance`, so the title bar, the
   toolbar's glass and the sidebar match) and as SwiftUI's colour scheme.
   Every colour is `Color.dynamic` (the iPhone's light values), resolved by
   the window's appearance, so light is the same board on paper, not a
   second design. Where a part can't be a token, it reads `colorScheme`:
   the globe (light: the satellite Earth washed towards the paper and cut
   out of space, with a hairline limb, and the route in ink), the
   verdict's glow and the split-flap's edge. The menu bar menu follows the
   Mac, whatever the setting.
4. **Numbers are monospaced, words are SF.** Times, codes, counts, money,
   ids and paths are SF Mono (`BoardFont`), so columns line up. Names and
   sentences are the system font. No bundled fonts.
5. **Labels are small tracked caps** (`Eyebrow`): a panel's or a figure's
   name, in mono.
6. **Colour only means status** (`Tone`): green ok (up, on time,
   connected), amber late or look at this (a cap near, a refusal, no phone),
   red broken (crashed, failed, cancelled), sky in the air, grey nothing to
   say. Everything else is ink or grey; a chart's series that aren't a
   status are greys (`Board.series`). The one exception is the system's
   accent: the sidebar's selection and prominent buttons are the system's.
7. **Status is a dot and a word** (`StatusTag`, `ToneDot`).
8. **One flourish**: split-flap tiles (`SplitFlap`), on short text only:
   the next poll's countdown. Never a sentence, a code longer than a few
   characters, or a number that changes width.
9. **Buttons**: the system's styles. In the toolbar, glass (`.glass`,
   `.glassProminent` on macOS 26 and later); the window's toolbar has no
   buttons of its own now (no Refresh: the server says when something
   changed). On a panel, `.bordered`, the panel's one primary
   action `.borderedProminent`, a path `.link`, a destructive one
   `role: .destructive`. Title Case for a button's words, as macOS ("Pair a
   Phone…", "Restart Server").
10. **Writing**: plain, sentence case, what is true and what follows ("No
    flights tracked. Save one in Deplane on your iPhone and it's polled from
    here."). Times 12-hour; durations "3 d 4 h".

## Tokens (`Theme.swift`)

The same hex values as deplane-ios's `Theme.swift`. Their source, shared
with the web frontend, is `design/tokens/` at the repo root: `npm run tokens`
writes `App/Design/BoardTokens.generated.swift`, which `Board`, `Space` and
`Radius` read (frontend/DESIGN.md). Change a colour there, not here.

|                          | Dark                               | Light                              |
| ------------------------ | ---------------------------------- | ---------------------------------- |
| bg, panel, raised, line  | #0A0C0F, #15181D, #20242B, #262B33 | #F4F5F7, #FFFFFF, #E8EBEF, #DEE2E8 |
| text, dim, faint, onFill | #F2F4F7, #8B93A0, #5A626E, #0A0C0F | #14171C, #5D6571, #8A919C, #FFFFFF |
| green, amber, red, sky   | #34C77B, #F5B83D, #FF6B5E, #6FB7FF | #178A52, #B87A08, #CF3A2E, #2B78CC |

**Tones** (`Tone.swift`): `ok` green, `late` amber, `broken` red, `air`
sky, `neutral` faint (`Tone.color`; `Tone.ink` is the word's colour, dim
for neutral). The server's state maps onto them (`StatusTone.tone`:
running ok, starting or stopping late, crashed broken, stopped neutral), so
the menu's dot and the Logs page's are the board's.

**Type** (`BoardFont`): `hero` 30 bold (the verdict), `headline` 15
semibold, `body` 13, `note` 12, and in SF Mono `eyebrow` and `tag` 10.5
semibold (tracked 1.5 and 1), `value` 22 bold (a figure; `valueWords` the
same in SF), `display` 30 semibold (the pairing code), `code` 13 bold (a
flight number, an airport), `time` 12 (times and amounts in rows), `small`
11 (ids, paths, log lines), `axis` 10 (a chart's labels).

**Space** 2 4 8 12 16 24 32 (`xxs` to `xxl`): panels 14 apart and 20 in
from the page's edge, rows `sm` apart. **Radius** `tile` 4 (a flap), `row` 8
(a highlight, the QR code's plate), `panel` 14. **Motion** `medium`.

**Text** (`BoardText`): `tag` (caps, underscores as spaces: "monthly_cap"
→ "MONTHLY CAP"), `time` ("7:51", the board's rows), `value` ("—" for
nothing), `capShare` (a cap's share and tone: amber from 80 %, red reached,
grey with no cap).

## Components

| Part                         | File             | What, and when                                                                                                                    |
| ---------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Eyebrow                      | Components       | a panel's or figure's label; never a sentence                                                                                     |
| SectionHeader, SectionDetail | Components       | a panel's head: the eyebrow, and a count, note or control on the right                                                            |
| ToneDot                      | Components       | a status as a dot; `halo` for the verdict                                                                                         |
| StatusTag                    | Components       | a status as a dot and a word in its tone; `pill` for a row's or header's one status, `dot: false` where a column of them lines up |
| StatValue                    | Components       | a figure: label with its dot, the value in mono (`words` for one in words), a note                                                |
| VerdictHeader                | Components       | the Overview's verdict: the dot with its halo, the title, a sentence of why                                                       |
| BoardPanel, `.boardPanel()`  | Components       | content on the board: solid, a hairline, 14 pt corners; `BoardPanel` with its header                                              |
| BoardRule                    | Components       | the hairline between a panel's rows                                                                                               |
| BoardPage                    | Components       | a page's scrolling column of panels on the board's near-black, under a hard top edge (`HardTopEdge`)                              |
| KeyValueRow                  | Components       | a label and its value on a panel (words, mono, a tone, or a control); the system's `LabeledContent` in forms                      |
| EmptyState                   | Components       | nothing to show, on a panel: a symbol, a sentence, the one action; a whole page uses the system's `ContentUnavailableView`        |
| SplitFlap                    | Components       | the flourish, short text only                                                                                                     |
| DayStrip                     | Components       | 30 days as bars in their tones; no data a full grey bar                                                                           |
| RouteLine                    | FlightComponents | ORIGIN ── DEST, sky for the part flown                                                                                            |
| FlightRow                    | FlightComponents | a tracked flight: number, route, status tag, next poll; what it cost under                                                        |
| ActivityRow                  | FlightComponents | a line of what happened: time, sentence (news in its tone), cost                                                                  |
| CapGauge                     | FlightComponents | the system's linear capacity `Gauge`, tinted by `capShare`                                                                        |

What's the system's, as the pages use it:

| Page           | System parts                                                                                           | Board parts                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| The window     | `NavigationSplitView` (system sidebar, badges), toolbar with `.glass`/`.glassProminent`                | `Board.bg` under the pages                                                                   |
| Overview       | Swift Charts, `Gauge`                                                                                  | `VerdictHeader`, `SplitFlap`, `StatValue`, `DayStrip`, `FlightRow`, `ActivityRow`, the globe |
| Flights        | `Grid`, `Label`                                                                                        | `BoardPanel`, `FlightRow`, `EmptyState`                                                      |
| Spend          | Swift Charts, `Gauge`                                                                                  | `StatValue`, `CapGauge`, `BoardPanel`                                                        |
| iPhone         | `.bordered` / `.borderedProminent` buttons, confirmation dialog                                        | `BoardPanel`, `KeyValueRow`, `DayStrip`, `EmptyState`                                        |
| Activity       | `Table`, `ContentUnavailableView`                                                                      | the board's mono for times and kinds                                                         |
| Logs           | `.bordered` buttons, `.link`                                                                           | `BoardPanel`, `ToneDot`, `KeyValueRow`                                                       |
| Settings       | `Form` `.grouped`, `Section` footers, `LabeledContent`, `Toggle`, `Picker`, `SecureField`, `TextField` | mono for the caps, `StatusTag` for a saved key                                               |
| Pairing window | `ProgressView`, `.bordered` / `.borderedProminent`                                                     | `Eyebrow`, `BoardFont.display`, `StatusTag`, the QR code on its plate                        |
| Menu           | the native `NSMenu` and its items                                                                      | `ToneDot` in the header; the info block's figures in monospaced digits                       |

Settings is the Deplane Server window's Settings page: the menu's
Settings… and `deplane-server://settings` open it there (there's no
separate Settings window).

## Do and don't

- Do reach for the system's part first, and style it only with the board's
  colours and fonts. Don't rebuild a toggle, a picker, a table, a form or a
  button.
- Do keep glass to the sidebar and the toolbar. Don't put glass, a
  gradient or a custom fill behind a button, a toolbar or a panel.
- Do use colour for status only. Don't colour a heading, an icon or a
  series for decoration.
- Do use the split-flap for the countdown. Don't put a pairing code, a
  sentence or a price on flaps.
- Do put numbers, codes, times and money in SF Mono. Don't use mono for
  sentences.
- Do say what's empty and what to do about it (`EmptyState`). Don't leave a
  panel blank, or show "—" where a sentence would say why.
- Do add a part to the gallery, in each of its states, before a page uses
  it.

## Checking it

Debug builds draw themselves (`deplane-server://snapshot`, README): each
page (`&page=overview`), the gallery (`&page=gallery&section=colours`), the
pairing window and the menu's parts (`&part=header`, `&part=info`), each
in both appearances (`&appearance=light` or `dark`, which also sets
Settings › Appearance). Take them on the macOS the app's users run, so they
show what users see. Unit tests (`Tests/DesignTests.swift`) cover the tones, the tag
text, the board's times and values, a cap's share, and what VoiceOver hears
for a strip and a route.
