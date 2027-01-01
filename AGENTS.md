# Game Hub — Agent Instructions

Game Hub is a collection of multiplayer party games. Each game is played on a shared
**Host** screen (TV/laptop) while players join from their phones via QR code. This file
captures the conventions and checks that apply to **every game** — follow them without
being asked.

Games live in two mirrored places:
- **Server:** `server/<game>/` — `index.js` (Socket.IO namespace mounter + REST + page
  routes), `game.js` (state-machine class with a `PHASES` object), plus any data/logic
  files. Mounted in `server.js`; metadata in `games.js`.
- **Client:** `public/<game>/` — `host.html`, `join.html`, `player.html`, `js/{host,join,
  player}.js`, `css/{base,host,player}.css`. Shared UI in `public/shared/` (topbar, modal,
  iris transitions).

---

## When creating a NEW game — reference the existing games first

**Do not invent structure.** Copy the closest existing game and adapt it. For turn-based /
question-style games use **Herd Mind** (`server/herdmind`, `public/herdmind`) as the
template; for real-time games use **Blob Ball** / **Shoot Ball**.

Reuse these patterns verbatim:
- **Three-page flow:** `host` (projection + QR + lobby + view stack), `join` (name entry →
  redirects to `/play`), `player` (mobile controller). Copy the join/lobby flow from an
  existing game — QR via `/api/<game>/qr`, `query:status`, `player:join`/`player:reconnect`,
  host-absent + round-locked overlays, `localStorage` keys `<game>.playerId` etc.
- **One shared Socket.IO server:** never call `new Server(httpServer)` a second time —
  reuse `httpServer._triviaIo` and add your own `.of('/<game>')` namespace, or WebSocket
  upgrades crash the whole app.
- **Host presence grace, inactivity auto-reset, reconnection snapshots** (`host:auth` /
  `player:reconnect` return full current-phase state), and the **6-emoji reactions** system
  (cooldown + host mute) — carry them over.
- **Hub button = reset + host away:** `host:leave` resets to defaults, sends the phones
  `state:reset`, then marks the host absent (see "Host → Hub" below).
- Register the game in `games.js` and mount it in `server.js` alongside the others.
- Add the new game to the **Games** list in `README.md` — a section with its emoji/name, a
  one-line pitch, and the numbered how-to-play steps, matching the format of the existing
  entries.

- **Every game is 3D**, lobby included, and falls back to its plain 2D page without WebGL:
  - The lobby comes from `public/shared/3d/stage3d.js`. Keep the standard `.lobby-grid` markup
    (QR panel, then players panel, each player row with `data-pid`), start `renderLobby()` with
    `Stage3D.lobby(id, state)` (before any early return for an empty list), and also call it on
    connect so a mid-game refresh has its players. `npm run test:3d` checks every game's lobby.
  - Turn-based games: copy `public/camo/js/scene3d.js` + `css/scene3d.css`. The scene draws the
    world and `host.js` only tells it what's on screen (`scene('vote', payload)`).
  - Real-time games draw with `public/shared/3d/kit3d.js` (copy `public/nong/js/render3d.js`), add
    a lobby world in `worlds3d.js`, and expose `figure()` so the lobby shows the **same**
    characters as the match.
  - The lobby's centerpiece (`hero`) is an **object from the game** (ball, bomb, start line), never
    something that looks like a player: the only blobs, beans or cows there are people who joined.
  - **Starting a game flows out of the lobby.** `stage3d.js` does it for every game when the page
    leaves `#view-lobby`: the panels slide off, then turn-based games carry on in the same world
    and the rest dive into the match. Just switch views at once; don't cover the start with a
    loading screen, and size match canvases from `offsetWidth/offsetHeight` (they zoom in).
  - **No timer runs during that flight.** Countdowns, deals, dice rolls and clocks start once the
    game is fully on screen: on the Host page wrap them in `Stage3D.ready(fn)`; on the server add
    `START_LEAD_MS` (`server/lead.js`) to the first phase after the lobby only (not Play again),
    and show no number on the Host or phones until the real count begins.
  - **Every game ends on a podium** (Empire and Rank Five excepted). Turn-based scenes call
    `S.podium()`; everything else calls `Stage3D.final(id, {...})` from `renderFinal()` **before**
    switching to `#view-final`. Win sounds and confetti go in its `cheer`, so they wait for the
    winner; pass `now: true` after a refresh so nobody is celebrated twice.
    One winner and one loser (two players, or `teams: true`) get the **winner's stand**, never a
    numbered 1st-place step, and nobody on the podium is ever seen on the ground first; both are
    automatic.
  - Logos are 3D icons, never emojis: add a model in `models3d.js` and run
    `npm run assets:icons <id>`.

---

## ✅ Roster is locked once the game starts — never punish an inactive player

A phone that backgrounds, locks, loses signal or switches apps **drops its socket**. That is
normal and constant on mobile — it is **not** a signal that the player quit. Once a player is
in the lobby when the host starts the game, assume they are in the game **for the whole
session**.

Never strip anything from a player because they look inactive or disconnected:
- **Never skip, forfeit or auto-play their turn**, and never advance a turn/round because the
  current player dropped.
- **Never end a phase early** by treating them as absent, and never count a phase "complete"
  because only the *connected* players finished.
- **Never remove them from the roster, the speaking order, the vote list or the leaderboard**,
  and never drop their already-submitted answer, vote or score.
- **Progress totals are always measured against the full roster** (`X / rosterCount()`), never
  against a live connection count — a drop must not shrink a denominator and silently trigger
  "everyone's done".
- **Kicking is lobby-only.** After the game starts, the only way a player leaves is an explicit
  host reset.

---

## ✅ Host → Hub = reset the game, then "host has left"

The Host's **← Hub** button (`host:leave`) is a full reset followed by the host going away —
in every phase, lobby or mid-game. The server handler must, in this order:
1. `game.reset()` with **default settings** (no `keepConfig`), and put any host-side toggles
   (e.g. `reactionsMuted`) back to their defaults;
2. tell the **phones** the game was reset — `ns.except(HOST_ROOM).emit('state:reset')` — so they
   drop their seat (clear `<game>.playerId`, keep the name for rejoining) and go back to join;
3. mark the host absent immediately (`hostLeftIntentionally = true`, `emitHostPresence(false)`),
   so the phone's usual host-absent overlay covers the join screen.

When the Host comes back, both screens are in a fresh lobby with no players and default
settings, and the phones' join page unlocks with the name pre-filled. An *unexpected* host
disconnect (closed tab, network) is different: it keeps the game and uses the grace window.

---

## ✅ Scalable UI — lists that grow with player count MUST scroll, never shrink or clip

Any UI that renders one element **per player or per round** (lobby chips, "players ready"
lists, per-round recaps, leaderboards, team lists) has to stay usable at **2 players and at
30+**. Before saying a screen is done, verify it with a large roster.

Rules:
- Items keep their **normal size** — never shrink text or truncate to fit more in.
- The list gets a **height cap + internal scroll**, so overflow scrolls instead of clipping
  or pushing other content off-screen. Keep any header (title/score/progress) pinned.

Recipe (host screens live inside an `overflow: hidden` centered stage):
```css
/* Simple: cap the list and let it scroll */
.some-list {
  display: flex; flex-wrap: wrap; gap: 10px; justify-content: center;
  max-height: min(42vh, 380px);
  overflow-y: auto;
}
/* Header pinned + list absorbs overflow: make the view a fixed-height flex column */
#view-final { align-self: stretch; min-height: 0; }
.final-view { display: flex; flex-direction: column; height: 100%; min-height: 0; max-height: 100%; }
.final-view > *:not(.scroll-region) { flex: 0 0 auto; }   /* header stays */
.scroll-region { flex: 0 1 auto; min-height: 0; overflow-y: auto; }  /* scrolls */
```
**Gotcha:** a `flex: 1` container (e.g. `.host-main`) has default `min-height: auto`, so it
**grows to fit tall content** and defeats the cap. Give such flex ancestors `min-height: 0`.
Always test the scalable view at ~25 players in a wide (TV/laptop) window, confirming the
list scrolls and nothing is clipped top or bottom.

**The game itself always comes first.** A side panel or scoreboard may only use space the board
leaves free; making it bigger must never make the board, arena or maze smaller at any window size.

---

## ✅ Dynamic UI — any player/game-driven text MUST handle long & numerous content

Whenever a UI component's contents come from **player input or game state** (names, chat,
answers, guesses, award/tie lists, category labels, scores, joined lists like `A & B & C`,
counts, etc.) — i.e. the value isn't a fixed string you control — you **cannot assume it is
short or singular.** Always design for the worst case: a **maximally long value** (names are
capped but can hit the limit; answers/questions can be long), **many values at once** (every
player tying, a big roster), and **the two combined** (many long values joined together).

**Player names are capped at 18 characters in every game**: `MAX_NAME_LEN = 18` on the server and
`maxlength="18"` on the join page.

Rules:
- **Never let it overflow its container or the screen, and never silently clip/cut off**
  meaningful text. Pick an intentional strategy and apply it every time:
  - **Wrap** long words so they break instead of spilling out — `overflow-wrap: anywhere`
    (or `word-break: break-word`) on the text element, plus `min-width: 0` on the flex/grid
    **item** (flex/grid children default to `min-width: auto`, which refuses to shrink below
    their longest word and forces horizontal overflow).
  - **Scroll** when a region can hold many items — cap its height and `overflow-y: auto`
    (see the scalable-lists section above); vertical growth from wrapped text is then
    absorbed instead of pushing content off-screen.
  - **Ellipsis** only where a single line is truly intended and the full value is available
    elsewhere — `overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0`.
    Don't ellipsis-away information the player needs to read.
  - For huge enumerations, prefer a summarised form (`A, B & 4 more`) over an unbounded list.
- This applies to **both host and player screens**, and to inline values (a name inside a
  sentence/heading) as much as to lists.
- **Verify with adversarial data before calling it done:** fill the value(s) to the max
  length, force the largest count (full roster / everyone tied), and confirm nothing
  overflows horizontally, nothing is clipped, and the layout doesn't break — at both small
  (phone) and wide (TV/laptop) viewports.

---

## ✅ Host-screen audio cues on state changes

The Host screen is across the room; people need an **audible cue when the game state
changes so they look up.** Every game must play sounds on notable transitions, e.g.:
- a player joins the lobby (ding),
- game start / countdown,
- a new turn/round/ranker/question begins ("look up!" cue),
- reveal / scoring,
- win vs lose at the end (distinct celebratory vs sad).

Use the existing Web Audio pattern (see any host.js): `getAudioCtx()` + `unlockAudio()`
(called on the Start click and first user gesture), then small oscillator helpers
(`playDing`, a rising arpeggio for new rounds, `playChime`, `playApplause`, `playSad`).
Call them from the host's render/transition functions. For the win celebration, load
`<script src="/shared/confetti.js" defer></script>` after `topbar.js` and call
`window.Confetti.burst([...your palette])` — a natural cannon-burst + shower. Don't hand-roll
confetti that just drops straight down.
Please reference the existing games as examples.

---

## ✅ Leaving a lobby or results screen leaves nothing behind

Sounds and visuals belong to the screen that made them. When the Host leaves the lobby or a
results screen (final results, or a round/hand results screen), nothing from it may carry
over — no floating reactions, no confetti, no applause or fanfare still playing over the
next screen (e.g. a quick **Play again** or **Back to lobby**).

The shared `/shared/topbar.js` (loaded by every host page) does the cleanup — just call
`screenChange(from, to, downtime)` from the host's view switch, **before** the new screen
plays its own sounds:
```js
function show(name) {
  if (window.screenChange) window.screenChange(currentViewName, name, ['lobby', 'reveal', 'final']);
  // …switch views…
}
```
- Reactions/emote bubbles are cleared on every view change.
- When leaving a view in `downtime` (default `['lobby', 'final']`; add your round-results
  views), confetti, applause and any Web Audio sound still ringing are cut — except when
  heading **into** the final results, so the win fanfare isn't chopped. Sounds started in
  the last ~0.5 s are spared, so the new screen's start jingle survives.
- Keep floating reactions on the shared class names (`.reaction-emoji` / `.reaction-float`
  / `.emote-bubble`), make confetti with the shared `window.Confetti.burst()` (its
  `.hub-confetti` pieces are cleared for you), and register recorded applause with
  `trackApplause()`, so the shared cleanup finds them.
- Every view switch must go through this — including shortcuts like a reconnect jumping
  straight to the lobby.

---

## ✅ Host screen must NEVER fall asleep

The Host screen sits on a TV/laptop across the room for the whole session, so it must stay
awake. **Every game's `host` page must acquire a screen Wake Lock** (and re-acquire it when
the tab becomes visible again) so the display never dims or sleeps mid-game. Do **not** add
wake locks to player pages — phones should be free to sleep normally.

Use the standard pattern (copy from any existing `host.js`, e.g. `public/trivia/js/host.js`):
```js
let wakeLock = null;
async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', function () { wakeLock = null; });
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', function () {
  if (document.visibilityState === 'visible' && wakeLock === null) acquireWakeLock();
});
acquireWakeLock();
// Re-acquire after the first user gesture (some browsers reject the initial request)
document.addEventListener('click', function once() {
  document.removeEventListener('click', once);
  if (wakeLock === null) acquireWakeLock();
});
```
Feature-detect (`'wakeLock' in navigator`) and swallow rejections — the Wake Lock API isn't
universal, so it must degrade silently where unsupported.

---

## ✅ "F" toggles fullscreen on every Host screen (and the Game Hub)

Pressing **F** on any Host screen toggles fullscreen on/off (the hub page, `public/hub.html`,
does the same via its own `toggleFullscreen()`). For host pages this lives in
`public/shared/topbar.js`, so a new host page gets it for free **as long as it loads
`/shared/topbar.js`** (every host page must) — don't re-implement it per game. It ignores
the key while typing in an input/textarea/select/contenteditable and when a modifier is held
(so Cmd/Ctrl+F still opens Find). Keep the `⛶ Fullscreen` topbar button too, and update its
label from a `fullscreenchange` listener (not from the button's click handler) so the label
stays correct whether fullscreen was toggled by the button, the F key, or Esc. Don't bind
**F** to anything else on a host page.

**In fullscreen the topbar auto-hides** (also shared, in `topbar.js`/`topbar.css`): it leaves
the layout so the game gets the whole screen, and floats back **over** the game (no layout
shift) while the mouse is at the top edge or on the bar, on a tap at the top edge, or on
keyboard focus. It stays out while its Settings menu or Help is open. Outside fullscreen the
bar is always shown. For this to work, every host page keeps `<body class="host">` and uses
the shared `.game-topbar`, and its layout must let the main area grow into the freed space
(no hard-coded topbar height offsets).

---

## ✅ Page transitions always wear the DESTINATION's theme

The iris loading cover shows **where you are going, never where you are leaving**. The
source page passes the destination's theme into `Iris.transitionTo`, which stashes it in
`sessionStorage` so the destination's preload script can paint it before first paint.

- **Hub → game** is driven by the game's `icon` and `color` in `games.js`. A new game
  **must** add both, or it inherits the default grey cover.
- **Game → hub** must always pass `window.Iris.HUB`:
  ```js
  if (window.Iris && typeof window.Iris.transitionTo === 'function') {
    window.Iris.transitionTo('/', origin, window.Iris.HUB);
  } else window.location.href = '/';
  ```
  **Never hand-copy the theme literal, and never pass your own game's theme here** — that
  is the bug this rule exists to prevent: leaving the game looks exactly like entering it,
  because the cover comes up in the game's own colour and icon. Keep the
  `else window.location.href = …` fallback so navigation still works if `iris.js` fails to
  load.
- **Every page that can navigate away needs all three includes** in `<head>` — not just
  `host.html`, but secondary pages like `practice.html` too:
  ```html
  <script src="/shared/iris-preload.js"></script>   <!-- sync, BEFORE iris.css/iris.js -->
  <link rel="stylesheet" href="/shared/iris.css" />
  <script src="/shared/iris.js" defer></script>
  ```
  `iris-preload.js` must stay **synchronous and first** — it has to run pre-paint or the
  cover flickers on arrival.

---

## ✅ The player screen wears the Host screen's color AND theme

Someone looking from the TV to their phone should see the same place. This covers **every**
phone page (join, player, practice) and **every** state: lobby, gameplay, results, "host left",
"match in progress", pause, popovers.

- **Match what fills the Host screen, not the brand color.** Look at the Host's lobby **and**
  its match, and take the phone's backdrop from what covers most of them. (Noggle's logo is
  green, but its Host is a wooden table with a green tray, so the phone is too.)
- **Carry over the material when there is one.** If the Host is wood, felt, paper or a night
  sky, a flat color is too plain: give the phone that surface and frame the main control the
  way the Host does.
- **Where it lives:** the page has `<html data-game="…">` and loads `/shared/phone.css` after its
  own CSS. Each game has a line there: `--ph-top` / `--ph-low` (backdrop) and `--ph-accent` /
  `--ph-deep` / `--ph-ink` (the Host's Start button). Textures go further down in the same file.
  Set the same `theme-color` in every phone page's `<head>`, and use `.btn-primary` for the
  main button.
- **No leftover colors in the game's own CSS.** Controls, panels, popovers and overlays must use
  the theme's variables or shades of them, never a hard-coded color from an older look.
- **Colors with a meaning stay:** a player's or team's color, right/wrong, suits, and warnings.
- **Changing one means changing the other.** A new sky, table or time of day on the Host (lobby,
  match or podium) changes the phone in the same piece of work.
- **Check it side by side** before calling it done: the Host's lobby and match next to the phone's
  join, lobby, in-game and "host left" screens, with all text still easy to read.

---

## Mobile / touch (player pages)

- **Mobile-first & cross-browser:** player pages are used on real phones, so they must be
  fully **mobile-friendly** — responsive layouts (tiny phones → tablets), respect safe-area
  insets, comfortable tap targets, and no horizontal overflow. They must also **work across
  browsers** (Safari/iOS, Chrome, Firefox, Android): use only widely-supported web APIs,
  feature-detect anything newer and provide a fallback, and verify on a narrow viewport
  (not just a desktop window).
- Kill double-tap-zoom with `touch-action: manipulation` on `body.<page> *`; disabled
  buttons need `pointer-events: none` (iOS ignores touch-action on disabled controls).
- **Player pages must NEVER zoom, and text must NEVER be selectable or highlightable.**
  This is absolute and applies to *every* page used on a phone (join, player, practice): no
  pinch or double-tap zoom, no long-press magnifier/callout, no selection, no tap highlight,
  no underlined times or numbers, no swipe back. The shared touch lock does all of it, so
  don't hand-roll one. In `<head>`:
  ```html
  <meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
  <meta name="format-detection" content="telephone=no, date=no, address=no, email=no, url=no">
  <meta name="google" content="notranslate">
  <script src="/shared/touchlock.js"></script>          <!-- sync, before the page's own scripts -->
  …the page's own CSS…
  <link rel="stylesheet" href="/shared/touchlock.css">  <!-- last -->
  ```
  How it works: every one of those browser gestures starts with the **first touch**, so the
  lock swallows `touchstart` everywhere except typing fields, links, regions that really
  scroll, and buttons that act on an ordinary tap; if a swallowed touch was a tap, it passes
  the `click` on. So:
  - Bind controls to `pointerdown` and call `preventDefault()` in it; that marks the control
    as press-driven, and it gets the strict lock.
  - Give joysticks, boards and drag areas `touch-action: none`, and a list that should scroll
    under a finger `overflow-y: auto` with `touch-action: pan-y`.
  - Write pressed styles as plain `:active`; the lock mirrors them for swallowed touches.
  - Stacking Royale has its own lock (`js/controls.js`) and loads this one only for the
    pressed look (`data-pressed-only`).
- **Two-tap confirm** for destructive/final actions (arm → "Tap again to…" → confirm).
  **Every "Tap again" arm MUST expire:** if the second tap doesn't come within a few seconds
  (default **4 s**, keep it in the 3–5 s range), the control quietly reverts to its original
  label/state. Keep the timer in a variable, clear it on confirm, on any explicit disarm and
  on re-render/phase change, so a stale timer can never revert a newer arm. Also cancel the
  arm early on a meaningful change (new phase, the option disappearing).
  **A tap anywhere else also cancels the arm:** while armed, a document-level `pointerdown`
  listener in the **capture** phase disarms on any tap outside the armed control (the armed
  button itself — and a sibling choice that re-arms itself — are excluded), so a stray tap
  never leaves a button half-committed. Bind both taps to `pointerdown` (see above) so a
  quick second tap isn't swallowed by the double-tap guard. Reference: `arm()`/`disarm()` and
  the outside-tap listener in `public/liarsdice/js/player.js`.
- **Removing a player from a lobby always asks first**, with the same popup in every game and for
  CPUs too: `window.confirmRemove(name, () => socket.emit('host:kick', …))` from `/shared/modal.js`.
- `showConfirm`/`showAlert`/`showToast` (shared modal) are **host-only** — player pages
  don't load `modal.js`, so guard with two-tap UX instead.

## CSS gotchas

- `min-height: 0` on `flex: 1` children so they don't grow past the viewport (see above).
- The `[hidden]` attribute loses to any class that sets `display` — add an explicit
  `.thing[hidden] { display: none }` when toggling via `el.hidden`.
- Host lobby: size panels from the grid (equal-height, QR shrinks to fit), never a fixed
  `vh`/`px` height on one panel.
- Host lobby: an "Open spot" placeholder and the player tile that replaces it must be the
  **same height** (shared `min-height`, `box-sizing: border-box`), so a join/kick swaps one
  for the other without the list jumping.
- Static CSS is cached — when verifying a CSS change in the browser, cache-bust the
  stylesheet (`link.href = ...+'?v='+Date.now()`) or it may not reload.

## Testing — always, before claiming done

Test **every change thoroughly** — both **manually** (in the browser: host + a player) and
with **automated tests** (extend the integration harness). Never claim something is done on
code inspection alone.

1. `node -c` every new/changed `.js` (server **and** client). Curl returning 200 does not
   mean the client script parses; also grep for duplicate function names (a hoist collision
   passes `node -c` but silently breaks the page).
2. Add/extend a socket-level integration harness like `scripts/itest-<game>.js` and run it.
3. Verify in the browser (host + a player), including the **scalable view at ~25 players**
   and the **audio cues**. Reconnect each role mid-phase.
4. Clean up afterwards and **return the environment to its normal state**: kill any dev
   server, bots, or watchers you started so the port is free (e.g. `pkill -f "node
   server.js"`), and delete temporary test/bot scripts. **Never leave a server running on
   the app's port** — it blocks the user from starting and testing their own copy locally.

## House style

- Match the other games for consistency: toggles as segmented **On/Off**-style controls,
  reactions, topbar/settings, attribution footer, colour-variable theming per game.
- **Attribution footer** ("Developed by Nick Liu …") only shows on the **player join and
  lobby/waiting** screens — never on the Host screen (not even its lobby) and never during
  gameplay. Keep it out of the player controller/eliminated/final views too (hide it whenever
  the active view isn't the lobby/waiting one).
  Gate it on the **game phase**, not just the active view: a "waiting" view is usually reused
  mid-game ("Dealing…", "Waiting for your turn…"), so a view-only check leaks the footer into
  gameplay. On the player page it is a page-level element placed **after** the reaction bar and
  pinned to the very bottom edge — copy the rule from an existing game verbatim:
  ```css
  body.player .player-attribution, body.join .player-attribution {
    position: fixed; left: 0; right: 0; bottom: calc(4px + env(safe-area-inset-bottom, 0px));
    text-align: center; color: rgba(255,255,255,0.55); font-size: 10px; line-height: 1.2;
    padding: 0 12px; pointer-events: none; z-index: 6;
  }
  .player-attribution[hidden] { display: none; }
  ```
  Leave room for it under the bar (the reaction bar's `margin-bottom` ends ~30px above the
  viewport bottom) and verify the two never overlap.
- **Reaction panel = downtime only.** The 6-emoji bar belongs on the **lobby/waiting screen
  after joining** and on the **results screens** (round/hand results and the final standings) —
  nowhere else. During live gameplay it steals space the controller needs and invites a
  mis-tap, so hide it for every playing phase. Gate on the **phase** (e.g.
  `LOBBY` / `HAND_END` / `FINAL`), not the active view, for the same reuse reason as the footer,
  and **enforce the same gate on the server** — reject a reaction sent from a playing phase
  (`reason: 'phase-closed'`) so a stale client can't spam the host mid-round. The bar is still
  additionally gated by the host mute and host presence.
- **A player's name inside a sentence always gets its own colour** (wrap it in the game's
  name span, e.g. `<span class="pname">`), so it reads as a person and not as body text.
- Only implement what's asked; don't add unrequested features, comments, or docs.
- **Do not create markdown files to document changes** unless explicitly requested.
