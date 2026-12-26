# Ski together

From the project root, use Node 24 and run `npm install` once. Start one copy of the game for your group.

    npm run multiplayer

This builds the game and serves it on the local network. Open the **Network** URL on the host too, so **Copy invite**
makes a link that works on other devices. A localhost link only works on the same computer. If copying is unavailable,
select the link shown in the room or give friends the code. Everyone needs the same server address and port.
Press Ctrl+C in the hosting terminal to stop the server.

## Playing

1. Open **Multiplayer** from the menu or pause screen. Pick a name and create a room.
2. Friends open the invite and choose **Join room**, or enter the six-character code on the same server.
3. The first player waiting in the room chooses a piste or the lodge. **Start together** takes everyone waiting
   there. Each player has a separate starting spot and chairlift seat.
4. **Play freely** closes the room panel. Stay connected and use the usual menu, map and pause controls.
   See friends by their coloured name tags, map dots and scores. For another group start, open the room again
   from pause. Only players with the panel open will move.
5. **Leave room** returns you to solo play. If a connection drops, the game tries to rejoin automatically.

The others who ski on the mountain, and sit beside you on the lift, are only there when you play alone: they would be
in different places for everyone.

## Crashing into each other

Players are solid, on skis and on foot. Meet at more than about 9 km/h and both fall; slower is a shove. Nobody can be
hit on the lift, inside the lodge or with a menu open, nor right after getting up.

Messages take time, and at 70 km/h a tenth of a second is two metres. Every frame therefore says when it was and how
fast the skier went, on the server's clock, and `rider.ts` draws the others where they are by now. The computer that
sees a crash first (`bumps.ts`) sends the other half of the blow to the other player, so that both always fall. The
server only passes it on between players who are close to each other.

## Hosting and development

- `npm run dev` and `npm run preview` also run the room server. Use two browser windows for local testing.
  The multiplayer command serves the built game and leaves personal music out by default.
- The Vite plugin in `vite.config.ts` calls `attachMultiplayer` in `server.ts`. A static file host alone supports
  solo play. To host elsewhere, attach the room server to the HTTP server serving the built game and forward
  WebSocket upgrades on `/multiplayer` to that same process. HTTPS pages use WSS.
- Rooms live in memory. Empty rooms expire after about 30–40 seconds. A server restart clears them.
  The server owns membership, seats and group starts. Browsers simulate skiing and report poses and scores
  up to 20 times a second. Scores are for friendly play and each browser
  keeps its own records, music, lighting and NPCs.
- `npm run check` checks types and style. `npm test` runs the full suite. To run only the room protocol tests,
  use `node --test multiplayer/server.test.mjs`. The two-player browser test in `game.test.mjs` uses the
  project's Chrome harness.
