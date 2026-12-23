# ASTRONAUTS

A single-player, third-person, low-poly survival horror game. Land on hostile planets, drag scrap out of dead facilities, and meet the Company's quota before the deadline.

## Play

**[Play in your browser](https://mygoodvibes24.github.io/astronauts-/)** (computer, iPhone, iPad or Android)

### Run it yourself

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm start
```

Open http://localhost:3000 in a desktop browser, enter a name and choose **PLAY**.

Pressing Esc or switching to another window pauses the game.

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
| Esc | Pause |

On a phone or tablet, the left thumb moves and the right thumb looks. Buttons cover everything else, and you tap a slot to choose an item. Turn the phone sideways for the best view.

Controllers work on phones and computers. Connect one by Bluetooth or USB and press any button on it. The button list is on the main menu. On a phone, **PHONE CONTROLS** on the main menu or pause screen hides the on-screen buttons.

## Monsters (spoilers)

| Name | How to survive |
|---|---|
| LURKER | Glance at it to drive it off. Do not stare. |
| HUSK | It is blind. Crouch, or stand still. |
| STATUE | It moves only when nobody is looking. |
| SKITTER | Two shovel hits. |
| DUNE MAW | Comes out at dusk. When the ground shakes, run. |

## Co-op

Online co-op for up to 4 players is built but switched off. Set `COOP` to `true` in `public/js/config.js` to show the room menu, chat (T) and crew list (Tab). Everyone must open the same server, and the room creator's browser runs the world.

## Code

| Path | Purpose |
|---|---|
| `public/js/config.js` | Planets, items, monsters and balance numbers |
| `public/js/level.js` | Level generation and collision |
| `public/js/sim.js` | The world: rules, monsters, economy |
| `public/js/net.js` | Solo, host and guest sessions |
| `public/js/render.js`, `audio.js` | Models, lighting and sound, all made in code |
| `public/js/suit.js` | The astronaut model and its animation |
| `public/js/ship.js` | The ship, inside and out |
| `public/js/main.js` | Input, movement and interface |
| `public/js/touch.js` | Phone and tablet controls |
| `public/js/gamepad.js` | Controllers |
| `server.js` | Static files and room relay |

Run the tests with `npm test`. [Three.js](https://threejs.org) is included in `public/vendor` under its MIT license.
