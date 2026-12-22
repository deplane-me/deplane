# Connection times

Whether there's time to make a connection, in a Live Activity
(`backend/src/push/connection.ts`) and in the app, goes by the **usual
minimum**: how long is usually allowed between two flights at that airport.

| Minutes from landing (at the gate, best known) to the next scheduled departure | Verdict |
| ------------------------------------------------------------------------------ | ------- |
| Under the usual minimum                                                        | AT_RISK |
| Up to 30 over it                                                               | TIGHT   |
| 30 or more over it                                                             | SAFE    |

It's a guide. The airline's own rule for a ticket can be shorter or longer,
and is the one that counts.

## The minimums

They're in `backend/src/reference/data/connection-minimums.json`, read by
`backend/src/push/usual-minimum.ts`. Without a better one, it's a worldwide
default:

| From          | To            | Minutes |
| ------------- | ------------- | ------- |
| Domestic      | Domestic      | 30      |
| Domestic      | International | 60      |
| International | Domestic      | 90      |
| International | International | 90      |

A flight is domestic when both its airports are in one country, or in one
area with no border checks between (`areas`): Schengen, and the US with
Puerto Rico and the US Virgin Islands.

Under `airports` are the ones an airline gives on its own site for its own
flights: Air Canada's in Canada and ANA's in Japan. Each has the page it's
from (`source`), the day it was read (`checked`) and what it covers
(`scope`). It counts only when both flights are on its `airlines`.

When an airport's country isn't known, there's no usual minimum: 45 minutes
is safe, 15 tight, as if it were 15.

## What it doesn't know

- A flight to the US that clears US immigration before it leaves (from
  Toronto or Dublin, say) lands like a domestic one, but counts as
  international, so its connection can look tighter than it is.
- Terminals: a change of terminal can take longer.
- The walk between gates. The app counts it when it knows it; the server
  doesn't.

## Adding one

1. Find it on the airline's or the airport's own site, given as a minimum
   for connections. Not a recommendation ("allow two hours"), and not a list
   put together by someone else: those have their own terms.
2. Add an entry under `airports`: `at` (IATA airport codes), `airlines`
   (IATA), `scope`, `source`, `checked`, and `minimums` as from, to,
   minutes. An end is `domestic`, `international`, a country (`US`) or an
   airport (`LGA`). The first that fits counts, so the narrower go first.
3. Add a case to `backend/src/push/usual-minimum.spec.ts`.
4. The app carries a copy of the file, which its CI checks against this
   one: update it there too.
