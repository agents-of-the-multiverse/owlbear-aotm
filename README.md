# Agents of the Multiverse for Owlbear Rodeo

An [Owlbear Rodeo](https://www.owlbear.rodeo) 2 extension that brings your
[AOTM](https://agents.ofthemultiverse.org) characters to the table:

- **Sign in with your AOTM account** from the AOTM button, with a short code you confirm on any
  device. No iframe ever shows the sign-in page (it refuses to be framed).
- **Link a token to an AOTM character**: right-click a token. Players link the tokens they
  placed; the GM links any token, to their own characters, the characters seated at their party,
  or the party's NPCs.
- **The AOTM card** of a linked token: portrait, hit points, defence, the system's tracks and
  conditions, and buttons for the character's main rolls.
- **Rolls reach the party's live table** on AOTM (the Tabula log on Lilienstern) as the player's
  seat, and everyone in the Owlbear room sees a notification.

MIT licensed. Version 0.1: the first step.

## Install (once it is published)

In an Owlbear room: *Extensions › Add custom extension*, paste the manifest URL, for example
`https://owlbear.ofthemultiverse.org/manifest.json`, then turn it on for the room.

The GM opens the AOTM button and picks **This room's party**: rolls from the cards then go to that
party's live table. Without it, a player's rolls go to the party where their character sits.

## How it works

| | |
|---|---|
| Sign-in | OAuth 2.0 device authorization grant against `auth.fantasymaps.org` with AOTM's own OIDC application (`336784454796257311`, which already allows *Device Code* and *Refresh Token*). The ID token is what AOTM's API and Lilienstern verify. A sign-in window (PKCE, `oidc-callback.html`) is a fallback that works only once its address is a redirect URI of the application. Tokens are kept in this site's own storage (partitioned under Owlbear), refreshed before they end, never put in Owlbear's metadata or broadcasts. |
| Token link | Item metadata `org.ofthemultiverse.aotm/link` = `{ "aotmCharacterId": "<uuid>" }` (`"npc": true` for a GM's NPC). About 90 bytes per token, nothing of the sheet. |
| Room's party | Room metadata `org.ofthemultiverse.aotm/room` = `{ "aotmPartyId": "<uuid>" }`, set by the GM. |
| Card | `GET /api/characters/{id}` with the viewer's own token: AOTM decides who may read it. The card reads the raw sheet like AOTM's cards do: the essential sheet directly, a dedicated sheet through its system's slot table (`<templates>/<game>/rules.json`, fetched at run time). |
| Roll | The player's own dice (WebCrypto). `roll.result` (mode `declared`) is appended to the party's Tabula log on Lilienstern with the user's own token, as their seat (the master may speak for any seat). The room gets a broadcast with words only (name, roll, result), shown by every client's background page as a notification. An NPC's roll stays with the GM. |

Where AOTM lives is read from `config.json` next to the manifest (production values are the
defaults), so a test stack needs no rebuild.

## What the servers need

- **AOTM's API**: the extension's origin in `AOTM_BEARER_CORS_ORIGINS` (production has `*`).
- **Lilienstern**: `LIL_TABULA_ANY_ORIGIN=on` (production has it).
- **AOTM's web app** (Netlify): `Access-Control-Allow-Origin: *` on `/assets/templates/*`, for the
  slot tables (charsheet branch `owlbear-cors`). Without it, cards of dedicated sheets show the
  name and portrait only.

## Develop

```sh
npm install
npm test          # unit tests (vitest)
npm run build     # dist/: a static site, serve it with CORS (GitHub Pages does)
```

`smoke/fake-obr.html` is a fake Owlbear host: it implements enough of the SDK's postMessage
protocol to load the extension from its manifest, with tokens, context menus, popovers, modals,
notifications, metadata and broadcasts. `smoke/smoke.mjs` drives a GM and a player in it with
Playwright against a local AOTM (test-stack auth) and a dev Lilienstern; see its header for the
variables.
