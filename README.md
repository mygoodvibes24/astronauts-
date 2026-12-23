# ASTRONAUTS

A first-person co-op survival horror game for 1 to 4 players. Land on hostile planets, drag scrap out of dead facilities, and meet the Company's quota before the deadline.

## Play

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm start
```

Open http://localhost:3000 in a desktop browser, enter a name and choose **PLAY SOLO**.

### Play with friends

1. One player chooses **CREATE ROOM** and shares the 4-letter code shown at the top right.
2. The others open the same address, type the code and choose **JOIN ROOM**.

Everyone must reach the same server. On one network, friends open `http://<your computer's IP>:3000`. To play over the internet, run it on any host that supports Node and WebSockets (set `PORT` if needed).

The room creator's browser runs the world. Keep that tab visible, because browsers slow down hidden tabs, and the run ends if that player leaves.

## How a run works

1. Set a course and buy gear at the ship terminal, then pull the launch lever.
2. You land at 8:00 AM. Find the facility (right click scans for it), take scrap and carry it to the ship.
3. Pull the lever to leave. At midnight the ship leaves without you.
4. You have 3 days to meet the quota. After the last one the ship goes to **THE DEPOT**, which pays full price. It pays less if you sell early.
5. Meet the quota and the next is higher. Miss it and you are ejected.

Each body left behind costs 10% of your credits. Progress is not saved between sessions.

## Controls

| Input | Action |
|---|---|
| WASD / mouse | Move / look |
| Shift / Space / C | Sprint / jump / crouch (toggle) |
| E / G | Pick up or use / drop |
| 1-4 or wheel | Choose item |
| Left click / right click | Use held item / scan |
| F | Flashlight (recharges on the ship) |
| T / Tab / Esc | Chat / crew list / pause |

## Monsters (spoilers)

| Name | How to survive |
|---|---|
| LURKER | Glance at it to drive it off. Do not stare. |
| HUSK | It is blind. Crouch, or stand still. |
| STATUE | It moves only when nobody is looking. |
| SKITTER | Two shovel hits. |
| DUNE MAW | Comes out at dusk. When the ground shakes, run. |

## Code

| Path | Purpose |
|---|---|
| `public/js/config.js` | Planets, items, monsters and balance numbers |
| `public/js/level.js` | Level generation and collision |
| `public/js/sim.js` | The world: rules, monsters, economy |
| `public/js/net.js` | Solo, host and guest sessions |
| `public/js/render.js`, `audio.js` | Models, lighting and sound, all made in code |
| `public/js/main.js` | Input, movement and interface |
| `server.js` | Static files and room relay |

Run the tests with `npm test`. [Three.js](https://threejs.org) is included in `public/vendor` under its MIT license.
