<p align="center">
  <img src="docs/readme/mark.svg" width="88" alt="BunnyCraft Together mark">
</p>

<h1 align="center">BunnyCraft Together</h1>

<p align="center"><strong>Paint, build, and play with a bunny. Two people, one link.</strong></p>

<p align="center">
  <a href="https://gamestudio42.github.io/bunnycraft-together/"><img src="https://img.shields.io/badge/Play_in_browser-7ec8f0?style=for-the-badge&labelColor=182837&color=7ec8f0" alt="Play BunnyCraft Together"></a>
  <a href="https://github.com/gamestudio42/bunnycraft-together/actions/workflows/pages.yml"><img src="https://img.shields.io/github/actions/workflow/status/gamestudio42/bunnycraft-together/pages.yml?branch=main&style=for-the-badge&labelColor=182837&label=Pages" alt="GitHub Pages deployment status"></a>
  <a href="https://github.com/gamestudio42"><img src="https://img.shields.io/badge/Game_Studio_42-182837?style=for-the-badge&labelColor=182837&color=7ec8f0" alt="Game Studio 42"></a>
</p>

<p align="center">
  A peaceful block game in the browser, made so Marcel Savegnago can build with his son.
  Paint with 23 colors, keep the bunny, the cat, and the dog, and open one shared room with a link.
  There are no monsters, no fights, and no scares. The words on screen are Brazilian Portuguese.
</p>

## Play

Open **[gamestudio42.github.io/bunnycraft-together](https://gamestudio42.github.io/bunnycraft-together/)**.

1. Press **Jogar** to continue the saved world, or start a new peaceful one.
2. **Build.** Right click places a block. Left click removes one. On a phone, the carrot takes and the brick places.
3. **Paint.** Press **Pintar**, pick a big color, and paint a wall. There are 23 colors. The bucket paints a patch of the same block.
4. Find carrots, plant them, or give one to the white bunny. It hops. A cat and a dog can come along too.

Falling, lava, and the void do not hurt.

### Play together

**Jogar juntos** opens a room for exactly two players.

1. One person presses **Criar sala**. The game shows a link that ends in `#join=<secret>`.
2. Send that link. The other person opens it and joins the same world.
3. Each player sees the other as a simple avatar: position and facing. The friend wears a pink shirt and the name **Amigo**.
4. Placing, breaking, and painting blocks is synced both ways. The host browser decides the world.
5. A third person who opens the link is refused: **Essa sala já tem duas pessoas.**
6. The host saves the world in this browser, the same way a solo game is saved, and can press **Jogar** later to continue it. The guest does not keep a second copy.

Leave the host tab open while the friend is in the room. Going back to the title closes the room.

The secret stays in the link fragment, so it is not sent to a web server. Public MQTT brokers (EMQX and HiveMQ) only carry the sealed handshake. The world and the avatars travel on a WebRTC data channel between the two browsers. The game can stay on static hosting or GitHub Pages. There is no dedicated game server.

**There is no TURN relay.** If both players are behind symmetric NAT or carrier-grade NAT, the browsers may not be able to connect. A normal home Wi-Fi usually works. The game does not add a paid relay.

### Secret base

In **Mundo**, a yellow path starts beside where you appear. Follow it to a pink picture on a wooden wall. Right-click the picture: the wall opens, and a stair goes down to a room with torches, a bed, a chest and a hay corner for the bunny.

### Village

Walk north-east from the start, about fifty blocks, until you see three little houses. The neighbours walk in the square. The iron golem is big and kind. Nobody fights.

| Action | Control |
| --- | --- |
| Walk | `W` `A` `S` `D` or arrows, or the touch stick |
| Jump | `Space` |
| Paint or build | `P` |
| Choose blocks | `B` |
| Fly, in free building | `F` |
| See the character | `V` |
| Menu | `Esc` |
| Help | `H` |

A pull request from this repository publishes a preview at
`/bunnycraft-together/pr-preview/pr-<number>/`.

## Develop

Requires Node.js 22 and pnpm 10.

```sh
pnpm install
pnpm dev        # http://localhost:5173
```

| Command | Purpose |
| --- | --- |
| `pnpm check` | Type check, lint, and tests |
| `pnpm build` | Production build in `dist` |
| `pnpm preview` | Serve the production build |

The Pages workflow builds `dist` and publishes the `main` branch to `gh-pages`.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

BunnyCraft Together is based on [Coelhinho Craft Pintar](https://github.com/gamestudio42/coelhinho-craft-pintar), a peaceful block game made for Antonio. That project is MIT licensed. This repository keeps that license and the copyright notice in [`LICENSE`](LICENSE).

The two-player room follows the design of [Void Dominion](https://github.com/gamestudio42/void-dominion): the host browser is the authority, peers talk over a WebRTC data channel, and public MQTT brokers only carry the handshake (`broker`, `compress`, `crypto`, `peer`, `session`, `signaling`). The networking in this repository is written for BunnyCraft Together.

## Licence

BunnyCraft Together is released under the MIT License ([`LICENSE`](LICENSE)).
Copyright (c) 2026 Game Studio 42.
