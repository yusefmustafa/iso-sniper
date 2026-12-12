# Snipefight

An isometric 1v1 sniper duel, played online in the browser. Create a match, send the link, your friend clicks it and you duel.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # simulation tests
npm run build    # static build in dist/, host anywhere
```

To try online play on one machine, open two tabs at `http://localhost:5173/?net=local`
(BroadcastChannel instead of WebRTC). Real WebRTC between two isolated browsers:
`npm run relay` (local signaling relay) and `npm run smoke:online` with the dev server running.

Live at https://snipefight.com. Pushing to `main` deploys it to GitHub Pages (`.github/workflows/pages.yml`).

Changes ship to `dev` (snipefight.com/dev/) first and reach production (`main`) only after they are tested there: see [docs/release-flow.md](docs/release-flow.md).

## Controls

| Action | Keyboard + mouse | Controller |
| --- | --- | --- |
| Move | WASD | Left stick |
| Look | Mouse | Right stick |
| Aim (red laser) | Hold right click | Hold LT / L2 |
| Shoot | Left click | RT / R2 |
| Sprint | Hold Shift | Hold LB / L1 (or click L3) |
| Roll | Space | A / Cross |
| Rematch | Enter | Start |
| Free the mouse (it is captured while you play); then click Leave match to quit | Esc | |
| Tuning panel (practice only) | ` | |

Keyboard + mouse and controllers both work; whichever you touched last drives your player. **Practice** on the front screen is a sandbox: a panel on the left spawns dummies (still, strafing or shooting back) and bots, removes them, turns damage off for you or the targets, slows the game down and tracks your accuracy. Keys: 1 dummy, 2 bot, 3 remove last, 4 / 5 damage, 6 speed, 0 reset, H hide, Tab frees the mouse to click the panel. New targets spawn where you aim.

## Rules (first playable)

- 3 HP each. A shot deals 1 HP. The empowered 2 HP shot only comes from rolling into focus (see kneel below); standing focus is accurate but never empowered.
- Focused shots go exactly down the laser. Hip-fire spreads inside an 8 degree cone, drawn as the cone cursor.
- One round in the chamber: 1.2 s bolt cycle after every shot (grey ring under you).
- Sprinting lowers the gun. Rolling straight into focus while still holding roll drops you into a kneel: you stay planted, your hitbox shrinks and the empowered shot charges in 0.5 s (the scope glints when it's ready). Firing it kicks you back about 0.8 m and stands you up. Let go of focus or roll to stand.
- Settings (top left while the mouse is free, or F2 any time): the hip-fire cone can stop at the cursor or run on to the wall.
  A Dev section has live feel toggles: roll direction (where you move / toward the cursor; a game rule, the
  match creator's choice applies online), sprint facing (snap / turn / keep facing the cursor) and the sprint
  rifle carry (across the chest / low ready / one hand).
- Getting hit cancels your focus and any charge (empowered shot included), stuns you for 0.25 s (no moving, shooting
  or rolling) and pushes you back, then you're invulnerable for 3 s (you blink white). Focus needs a fresh press after a hit.
  You can still shoot while invulnerable; shots that hit you stop in a white burst and do nothing.
- First to 3 rounds wins.

All numbers live in `src/config.ts` and can be changed live from the tuning panel.

## Pool Brawl (prototype)

A third mode in the room's Customize, and **New: practice Pool Brawl vs a bot** on the front screen. A live pool
table: everyone moves and shoots in real time on a felt with six pockets and a rack in the middle.

- Each player owns a set of balls in their color (7 each in a duel, 3 or 4 each with more players). Any of your
  balls dropping scores you a point, whoever knocked it in.
- Shooting a ball sends it away from where the bullet struck it, so cut shots work like real pool. The laser stops
  on the first ball and a short guide shows where it would go. A Rail Shot hits much harder. Walking or rolling
  into a ball doesn't move it: balls are solid, and they bounce off players.
- One shot kills (a point for the shooter). The player comes back where they fell after 2.5 s, protected for 2 s
  (until they shoot). A fast ball slams a player back and stuns them: knocked into a pocket, it's the hitter's point,
  and the player comes back at a respawn point.
- Once all your balls are down, sink the 8 to win on the spot. Sinking it earlier is a foul: -1 point and it comes
  back to the middle.
- The match clock runs like Blitz: most points when time is up wins, a tie goes to overtime. No power-ups yet.

Physics lives in `src/sim/pool.ts` (deterministic, rolled back like the rest of the sim), drawing in
`src/render/pool.ts`, numbers under "Pool Brawl" in `src/config.ts`.

## 8-Ball (prototype)

A fourth mode in the room's Customize, and **New: practice 8-Ball vs a bot** on the front screen. Turn-based
8-ball where your bullet is the cue. The camera squares up to a big table; you walk the walkway around it.

- On your turn you get one shot. The bullet flies over the table and strikes the first ball on its line; hit the
  white cue ball and it rolls off along the bullet's line. Shots never hurt players.
- Power: hip fire is a medium shot. Hold Aim and a power meter swings (the ring at your feet and a bar at the
  bottom); fire when it's where you want it. A Rail Shot (roll into a kneel) is a power break.
- While you aim, a guide shows where the cue ball goes, the ball it hits and where that ball heads (red if it's not
  a legal ball for you).
- 8-ball rules, kept simple: sink one of yours and you shoot again. The first legal pot claims solids or stripes.
  Fouls (missing every ball, shooting an object ball, the cue touching nothing or the wrong ball first, a scratch,
  or the 30 s shot clock) pass the turn and give the other side two shots. Sink the 8 after your group to win; early
  or on a foul loses. The 8 on the break wins (golden break).
- 3 or 4 players play as two teams (slots 1 + 3 against 2 + 4), taking turns.

Rules and physics live in `src/sim/eightball.ts`, drawing in `src/render/eightball.ts`, the bot in
`src/bot/eightball.ts`, numbers under "8-Ball" in `src/config.ts`.

## Online play

Flow: type a name, click **Create online match**, send the link. Your friend opens it, types a name (it
can't match yours) and joins, then presses **Ready**. The host (the link's creator) is always ready and clicks **Start match**
once the guest is ready.
A link holds up to six players; anyone else who opens it sees "match full". In the room, if the host leaves, the room closes.
During a match nobody leaving ends it: a bot takes the empty seat (the next player takes over as host if the host left),
and whoever left can open the same link again to get their seat back. Someone left alone waits up to 60 s for them,
then goes back to the room (the host) or the menu. A peer whose sim drifts out of sync gets the host's state and carries on. After the match a results card shows
the winner, the final score, accuracy, shots landed, empowered hits and the longest hit.


Peer-to-peer rollback netcode, no game server:

- **Finding each other:** the match link is `…/#<room>`. [Trystero](https://github.com/dmotz/trystero) uses public
  Nostr relays to exchange WebRTC offers, then the two browsers talk directly. Hosting is a static site, cost $0.
- **Rollback:** both browsers run the full sim. Your input applies after a 2-frame delay (33 ms, `?delay=N`
  to change). The opponent's input is predicted (they keep doing what they last did); when their real input
  arrives and differs, the sim rewinds to that frame and replays to now. Up to 8 frames of prediction, then it waits.
- **Shots:** hitscan is resolved inside the sim on the frame it was fired, so the shooter's laser is the truth.
- **Time sync:** the peer that runs ahead skips a tick now and then so neither side rolls back more than needed.
- **Determinism:** the sim uses its own sin/cos/atan2 (`sim/dmath.ts`) so Chrome, Firefox and Safari compute
  identical bits, and inputs are quantized to small integers on the wire. Every 60 frames the peers compare a
  state hash; a mismatch shows a DESYNC warning in the corner.
- **Smoothing:** a rollback correction to a player's position is blended out over ~60 ms instead of snapping.
- **Tuning:** the host's tuning values are sent at match start; the panel is locked during online matches.
- **Limits:** no TURN relay yet, so a few strict networks (some corporate or mobile carriers) can't connect directly.
  P2P means no cheat protection; fine for playing with friends.

## Playing a bot

No one around? There are three ways to play the bot, all with the same scripted AI (`src/bot/brain.ts`).
It plays through the normal input path, so online it goes through the real netcode like a human would.
Difficulty (Easy / Normal / Hard) is in Settings.

The bot finds its way around cover on a half-meter walking grid (`src/bot/nav.ts`), goes for power-ups it
can reach first and uses each one its own way (Grenades lob over cover, Rail Gun through cover, Ricochet bank shots,
Tripwire fences, bolder with a Shield, Phase blinks), stays off enemy tripwires and Rail Gun trails, keeps
out of the way of anything that moves on the map, rolls out of a Rail Gun lined up on it, and gets out from
under grenade markers coming down on it. It leaves
the Practice pads alone (those are yours).

- **Practice:** offline, on the front screen. Press 2 (or + Bot) in the sandbox panel; skill is set there too.
- **Online, on this computer:** create a match, then click **No one around? Add a bot**. A small window opens,
  joins your link as "Claude Bot", readies up, and you click Start. Real WebRTC and Nostr signaling, but
  near-zero ping since both ends are on one machine. Any tab opened with `?bot` (or `?bot=hard`) before the
  `#room` is a bot.
- **Online, from GitHub's servers (real ping):** create a match and copy the link, then on GitHub go to
  **Actions → Summon a bot → Run workflow**, paste the link and run it. The bot joins in about a minute
  (it has to install a browser first) and stays up to the minutes you chose, rejoining if you reload.
  The same thing runs anywhere with `npm run bot -- "<link>" --level hard --minutes 20` (needs Playwright).

## Code layout

```
src/
  config.ts          every tunable number
  sim/               the game rules: pure, deterministic, no DOM (runs headless or on a server)
    sim.ts           step(state, commands) at a fixed 60 ticks per second
    arena.ts         layout, collision, raycasts
    types.ts         plain-data state and the per-tick Command
    dmath.ts         deterministic trig for cross-browser lockstep
  net/               online play
    rollback.ts      rollback session: prediction, rewind/replay, time sync, seats (drops, host handoff, rejoin), desync check + repair
    webrtc.ts        Trystero + WebRTC transport (reliable handshake, unreliable input channel)
    handshake.ts     who is P1, seed and config exchange
    channel.ts       transport interface, BroadcastChannel and fake-latency transports
    codec.ts         Command <-> small integers on the wire
  input/             devices -> Command (keyboard+mouse, gamepads)
  render/            Three.js scene, HUD, placeholder WebAudio sounds; reads state only
  bot/brain.ts       scripted bot: reads the state, returns a Command each tick
  bot/nav.ts         the bot's walking grid and path finding around cover
  dev/tuning.ts      live tuning panel
tests/               rules, determinism and rollback tests (80 ms latency, jitter, 10% loss)
tools/               local Nostr relay, a two-browser WebRTC smoke test, the headless bot runner (bot.cjs) and an emulated phone player that joins a match link and plays with real touches (mobile-web-client.cjs); web-client.cjs is one scripted desktop browser that creates or joins a room (link or code)
```

The simulation never reads a device or a clock, which is what makes rollback possible.
