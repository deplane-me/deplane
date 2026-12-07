# Getting a FlightAware key

Real flight data comes from FlightAware's AeroAPI, on a key of your own that
FlightAware bills. Without one the server runs on Preview's made-up flights.

**How to get one: [deplane.me/flightaware](https://deplane.me/flightaware/).**
It's a few steps on FlightAware's site, about 10 minutes, with screenshots.
The web UI's and the Mac app's Settings › FlightAware show the same guide
while there's no key, under the key field. Their Overviews lead with a card
whenever there's no key (on a new server, and again after Remove Key, until
a key is saved), "Add a FlightAware key for real flights", whose Add a Key
opens Settings at the key field. The guide is read from that
page's `guide.json` (https://deplane.me/flightaware/guide.json), so the steps
are kept in one place, the website, and change without a new release. With
no connection to the website, they show a link to the page instead.

Once you have the key, paste it into the web UI's Settings › FlightAware, or
the Mac app's Settings. The web UI tests the key as it saves it (the Mac app's Test Key checks it on asking), then the server keeps
to the caps you set: $5 a month, $2 a day and $0.50 an hour unless you change
them. A typical flight costs about $0.25 to follow from booking to the gate
(docs/server.md, "What it costs"). FlightAware's prices are on [its pricing
page](https://www.flightaware.com/aeroapi/portal/#pricing).

AeroAPI's Personal plan includes $5 of free use every month ($10 for
FlightAware's ADS-B feeders), plenty for one person following many flights;
Deplane's spend caps stop polling at the limits you set. The default monthly
cap is the same $5, so with the defaults polling stops at about the point the
free use runs out. Deplane counts by its own price list (and FlightAware's
month is its own), so treat the caps as a limit you set, not a promise of a $0
bill: anything else using the same key counts against the free use too.

For automated installs the key can come from the environment instead
(docs/configuration.md).

## The guide's format

`guide.json` is version 1:

```json
{
  "version": 1,
  "title": "…",
  "summary": "…",
  "url": "https://deplane.me/flightaware/",
  "steps": [
    {
      "title": "…",
      "text": "…",
      "image": "https://… (absolute)",
      "imageAlt": "…",
      "link": { "label": "…", "href": "https://…" }
    }
  ],
  "notes": ["…"]
}
```

An app shows only a version it knows; anything else, or no answer, and it
falls back to the link. A change that an app reading version 1 couldn't show
is version 2. The web UI's reader is `frontend/src/components/setup/guide.ts`
(the page's Content-Security-Policy allows https://deplane.me for it:
`backend/src/app.setup.ts`), the Mac app's
`platforms/macos/App/Models/KeyGuide.swift`.
