# The Board look, on the web

The frontend wears the Board, the look of the Deplane iPhone app and of the
Mac app: a departures board, dark by default. The rules, the type and the
parts are the Mac's, in [platforms/macos/DESIGN.md](../platforms/macos/DESIGN.md):
read that first. This page is what's different here, and where things are.

## Tokens: one source

Every colour, size, radius, font, shadow and blur is a token in
`design/tokens/` at the repo root (W3C Design Tokens: `$value`, `$type`,
`$description`). A colour's `$value` is dark's, its light one is in
`$extensions["app.deplane"].light`, and `mac: true` marks those the Mac app
has too. `npm run tokens` (Style Dictionary, `scripts/tokens.ts`) writes:

- `src/styles/tokens.css`: Tailwind's theme, so classes are the tokens'
  names (`bg-panel text-dim rounded-panel p-lg gap-md font-mono text-eyebrow`),
  with light values for `data-theme`.
- `src/styles/tokens.ts`: the scales' names, for `cn` (`src/lib/utils.ts`).
- `../platforms/macos/App/Design/BoardTokens.generated.swift`: the Mac's
  colours, spacing and radii, which its `Theme.swift` reads.

Change a token, run `npm run tokens`, commit what it wrote. The repo's tests
(`test/tokens.spec.ts`) fail when a generated file is stale. deplane-ios has
the same hex values in its own `Theme.swift`, by hand.

## Theme

`data-theme` on `<html>`: `dark` (or none) is the default, `light` is light,
`system` follows the device. `src/theme.ts` keeps the choice per browser
(`applyTheme(theme, { save: true })`, under `deplane.theme`); the Settings
page's Theme control calls it.

## Parts

The Board's parts are `src/components/board/`, one file each, with a story
beside it (`*.stories.tsx`) showing its states and saying when to use it. The
parts with behaviour (Button, Switch, Segmented, TextField) are built on
shadcn's components on Base UI (`src/components/ui/`, styled on the tokens,
shadcn's variables mapped onto the Board's in `src/index.css`). Reach for a
primitive for anything with behaviour (a menu, a dialog, a select) and style
it with the tokens; don't hand-build one.

- `npm run storybook --workspace frontend` opens Storybook on
  http://localhost:6006, with a Dark/Light switch in its toolbar.
- `npm test --workspace frontend` renders every story in headless Chromium
  (`npx playwright install chromium` once) with its accessibility checks:
  a violation fails the run. The parts' rules are plain functions with unit
  tests (`src/components/board/rules.ts`, `board.spec.ts`).

## Different from the Mac

- Glass (the `glass` and `glass-bar` utilities) is the sidebar's and the
  toolbar's only, and falls back to a solid fill with reduced transparency.
- `accent` (#0a6cff) is the system accent the Mac gets for free: the
  sidebar's selection and the page's one prominent button. It is also
  shadcn's `primary`.
- Fonts: SF on Apple devices, else Inter and JetBrains Mono, served from the
  app itself (`@fontsource-variable/*`), so it works offline on a LAN.
- The toolbar's `LivePill` says whether the page is getting the server's
  pushes; there's no Refresh.

# The app

## Signing in

The backend's `OPEN_ACCESS` setting (`off` by default, `backend/src/env.ts`)
decides whether a request with no API key gets in (`backend/src/access/access.ts`
is the one place: a key that is sent is still checked, and a request that
came over Iroh always needs one). With it off, the web UI has a key of its
own, like a phone:

- `src/api/auth.ts` keeps it in localStorage (`deplane.apiKey`) and every
  request sends it as `Authorization: Bearer …`: GraphQL (`src/api/graphql.ts`)
  and `GET /api/events` (`src/live/connection.ts`).
- A 401 for what the browser sent (no key, or one revoked since) forgets the
  key and the root route (`src/routes/__root.tsx`) shows the Sign in page
  (`src/components/sign-in.tsx`) instead of the shell.
- Sign in takes a pairing link's code, traded at `POST /api/pair` with
  `client: "browser"` (`src/api/sign-in.ts`; the key is named `browser: …`
  and isn't a phone, `src/model/phones.ts`), or a pasted key, tried on a query
  first. Settings › Access has Sign Out while a key is kept.
- Sign in takes the pairing link pasted (its code is read out of it,
  `codeOf` in `src/model/pairing-link.ts`; a bare code works too). On a phone
  (`src/lib/use-on-phone.ts`: an iPhone or Android user agent, or a screen
  640px or narrower), the link can go to the Deplane app instead: Open in
  Deplane links `deplane://pair?code=…&url=<this origin>`.

Pairing is a link, never a code to type. Wherever the web UI makes one
(Phones, the setup's "Pair your iPhone", People's "Invite a friend") it
shows Open in Deplane (`OpenInDeplane`, `src/components/pairing.tsx`), the
QR code and Copy Link, and not the code. On a phone, the web UI open on the
phone itself, Open in Deplane comes first, prominent, above the QR code; on a
computer the QR code leads and Open in Deplane is a small button after it.
A Preview Server makes none (it refuses `createPairing`): its "Try it on
your iPhone" is the App Store link (`APP_STORE`,
`src/components/setup/guide.ts`, a placeholder until there's a listing) and
that the app opens on the demo by itself.

With `OPEN_ACCESS=on` nothing asks: anyone who can reach the server can use
everything the API offers. compose.yaml, `npm run dev` and
`platforms/kubernetes/`'s Deployment (its Ingress is LAN only) run it that way; the Mac app turns it
off and has its own window.

## The shell

`src/routes/__root.tsx` wraps every page in `AppShell`
(`src/components/shell/`): the glass Sidebar (the status box, pages, tracked
flights, Server) beside a column under the glass Toolbar (the page's title
and the LivePill); under 840px the Toolbar on top, with the app's icon and
name over the title, and the glass TabBar at the bottom. The status box is
the Mac's SidebarStatusCard: the app's icon (the Mac app's, in `public/`),
its name and the Overview's verdict in a word (`useVerdict`), a link to the
Overview. The Overview's hero bleeds out over the column's padding to its
edges, so a change to the column's padding changes the hero's too. The root's search param `?mode=` (`live`, `preview`, `mock`; zod as
a Standard Schema validator; live when absent) picks the data source, is kept on
every link, and is `useMode()` (`src/api/use-mode.ts`). The sidebar has no
Logs: the backend serves its process logs to no client.

## Adding a page

1. The route is a file in `src/routes/` (TanStack Router's file routes;
   `src/routeTree.gen.ts` is written by the Vite plugin). Give it
   `staticData: { title }`: the Toolbar and the tab show it. URL state is
   `validateSearch` with a zod schema.
2. Its body is Board parts (`src/components/board/`). The page renders
   panels only: the shell draws the navigation.
3. Its data are typed queries (below), through `useQuery`.
4. The figures and words come from `src/model/` (ported from the Mac app,
   with its tests' cases): `verdict.ts` (the Overview's verdict),
   `overview.ts` (the countdown, the cards, the strips),
   `flights.ts` (a flight's name, route, status tag and tone, next poll),
   `activity.ts` (LATEST lines), `spend.ts` (the projection and headline),
   `phones.ts`, `text.ts` (durations "3 d 4 h", ago, money "$0.005", 12-hour
   times, tags). Add a rule there with a spec, not in a component.

## Data

- A query is `graphql(`…`)` from `@/gql`: GraphQL Code Generator's client
  preset (`codegen.ts`) types it from `backend/schema.graphql`, as a
  TypedDocumentString, and `request(document, { mode, variables, signal })`
  (`src/api/graphql.ts`) posts it. After changing a query or the schema,
  `npm run codegen --workspace frontend` and commit `src/gql/`;
  `codegen.spec.ts` fails when it's stale. TanStack Query is the only cache.
- Query keys (`src/api/keys.ts`): `queryKey(topic, mode, ...rest)`, so
  `['flights', 'live', 'tracked']`. The first part is the topic whose change
  makes it stale (`flights`, `usage`, `phones`, `iroh`, `audit`), or
  `server` for what none covers. A query that reads two topics is two
  queries. Write factories with `queryOptions` beside the shell's
  (`src/api/shell.ts`), and reuse them: the sidebar's queries are cached
  for every page.
- The admin parts (the sidebar's build and footer, Spend, the Overview's
  spend, polls card and LATELY, Activity, People, Settings but the theme,
  Phones' lists) show only where the server's `viewer { canManageServer }`
  isn't false (`useCanManageServer()`, `src/api/viewer.ts`, read before the
  first page): a Preview Server, and a member (a friend the owner invited,
  `role: MEMBER`), answer FORBIDDEN to their fields. Their queries are sent
  only once it's true (`enabled`), so none is refused. A member isn't asked
  `setupStatus` either (`useIsMember()`): they see their own flights, live,
  Settings' theme and Sign Out, and Phones' "Pair another phone of yours".
- People (`src/routes/people.tsx`, the owner's): invite a friend
  (`createInvite`), the invites and flight shares with who joined from each,
  the members with Remove, and the friends' settings. Its queries are under
  the `phones` topic, which the server's `invite.*` and `user.*` events
  publish.
- Live updates (`src/live/`): one `fetch` of `GET /api/events?mode=…` per
  page, read with eventsource-parser (EventSource hides the 15 s heartbeat
  comments). Each `changed` (its payload checked by zod) invalidates the
  queries whose key starts with one of its topics, and TanStack Query
  refetches what's on screen; a payload it can't read invalidates
  everything. No heartbeat for 20 s is a dropped connection. A drop retries
  after 1, 2, 4 … 30 s (±50% jitter), says Reconnecting, then Offline after
  three failures, and invalidates everything when it's back. `useLive()` is
  its state (the LivePill, the sidebar, the verdict). No polling, no
  Refresh.
