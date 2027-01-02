# postbag.website

The postbag landing page: one `index.html`, with a splat-portrait hero.

## Editing the pages
Two pages, both plain HTML between the `EDIT BELOW` comment and the footer:
- `index.html`, the home page: hero, the current release (the "New single" link under the tagline),
  About, Listen, See (live session and upcoming shows) and Contact. The upcoming-shows block stays hidden
  until you add a row to its list.
- `press.html`, the press kit: bios in three lengths, members, photos, selected past shows, reach figures
  and contacts. Member bios and contacts appear on both pages: keep them in step.
- `rider.html`, the technical rider (stage plot, inputs, notes). It is not linked from anywhere and asks
  search engines not to index it: send the address to venues directly. Anyone with the address can open it.

Shared styles live in `src/site.css` (colours are the CSS variables at the top). The press page's
tabs, copy and photo zip live in `src/press.js`.
The hero photo is the `<splat-portrait>` element in `index.html`.

## Deploying
Every push to `main` builds and publishes to GitHub Pages (`.github/workflows/deploy.yml`).
One-time setup: repo Settings → Pages → Source: **GitHub Actions**.
The site's public address lives in `.env` (`VITE_SITE_URL`); the build fills it into the absolute
`og:url`, `og:image` and canonical links in `index.html`, so link previews show the photo.
The preview image is `public/og.jpg` (1200×630).
It currently points at the GitHub Pages address.

Custom domain later:
1. Change `VITE_SITE_URL` in `.env` to the domain, with a trailing slash (e.g. `https://example.com/`).
2. Add a file `public/CNAME` containing just the bare domain (e.g. `example.com`).
3. Set the domain in Settings → Pages, and point DNS at GitHub Pages.

# The `<splat-portrait>` component

A photo rendered as a cloud of soft gaussian dots. It tilts in 3D (±14° by default)
as visitors move the mouse, or drag on a phone. Built with Lit and three.js. No 3D model needed.

## The world (`world` and `fill`)
On the home page the portrait has `world fill=".hero"`: only the people and their gear are drawn
(the people mask in the depth map, plus anything near the camera), standing in a procedural dark
fantasy world that covers the whole hero: the night from the DUSTY cover (a big cratered lavender
moon, indigo sky, pink wisps, purple grass), jagged ridges, moonlight shafts,
ground mist, rising dust motes, falling ash,
a raised stone stage with a glowing rune circle and two fire braziers,
and a crowd in front of the stage: the raised hands cut from the ARBORETUM cover
(`public/splat/crowd.webp`, with the logo and advisory sticker patched out), in three rows that
shift with the tilt and sway slowly.
Enclosing the back of the stage, on a stone floor, curves an arcade of the ARBORETUM arches: the cover's window (tracery, flower
panels, organ pipes; `public/splat/window.webp`) in the middle, its plain arches
(`public/splat/arch.webp`) repeating around it in dark stone.

The duo shows in true colour, graded to the violet night and relit for the scene: a surface
direction from the depth map, a dim violet ambient, the moon's cool edge from behind on the right,
a warm flickering fill from the gold light, the two braziers as warm flickering side lights,
and the gold circle glowing faintly from below. In the world the people get twice the dots along
each edge (only where they are), their depth is smoothed so the bodies aren't lumpy, and they sway
slightly, pivoting at the feet, each at their own pace. A **Negative** button on the portrait fades to the
inverted look.
The whole scene is then shown through a "looking portal" pass (`src/splat-portal.js`): a slow
ripple that grows toward the edges, colour fringing, print grain, paper fibre and hatching, and an
oval opening with a wobbling, faintly glowing rim. It lives in `src/splat-world.js`
and is all shaders and simple geometry, so there is nothing extra to download. It sits in the same
3D scene as the dots, so tilting moves the layers against each other. Remove `world` to go back to
the photo in an oval.

## How it works
1. `scripts/depth.py` estimates depth from the single photo with Depth Anything V2 (small, ONNX, CPU).
2. `scripts/pack.py` sharpens the depth at the people's outlines using their masks, then writes
   `public/splat/NAME-photo.webp`, `NAME-depth.png` (R = depth, G = people mask, B = background depth) and
   `NAME-bg.webp` (the photo with the people painted out, drawn as a second layer behind them so
   tilting reveals a soft background instead of black gaps). About 200–300 KB per photo.
3. `src/splat-scene.js` draws one dot per grid cell, about 86k points. Each dot is pushed toward or away
   from the camera by its depth. Viewed straight on, the dots reproduce the photo exactly. Tilting
   separates them by depth.

## Run
    npm install
    npm run dev          # http://localhost:5173
    npm run build        # static site in dist/

## Use another photo
    # needs the Python venv (onnxruntime, numpy, scipy, pillow) and .models/depth_anything_v2_vits_dynamic.onnx
    python3 -I scripts/depth.py path/to/photo.jpg prep/depth-NAME.png
    python3 -I scripts/pack.py NAME path/to/photo.jpg prep/depth-NAME.png [mask.png ...]
    # prints the pivot to use; then point the `<splat-portrait>` in index.html at it
Masks are optional. They keep the people crisp and stop dots from smearing between them and the background.

## Attributes
- `src`, `depth`: asset URLs
- `range`: max tilt in degrees (14)
- `depth-scale`: strength of the 3D effect (1.5)
- `pivot`: depth (0–1) that stays still while the rest moves (0.7, about where the people are)
- `density`: dots along the long edge (360; ×0.7 on small screens)
- `label`: accessible description

## Weight and performance
- Page JS: about 8 KB gzipped. three.js (about 134 KB gzipped) loads only when the element is near the viewport.
- The plain photo shows until WebGL is ready, and stays if WebGL is unavailable.
- Pixel ratio is capped at 1.5×. Rendering pauses when the element is off-screen.
- When the pointer leaves, the view holds its last angle and the dots slowly breathe (expand and contract). With prefers-reduced-motion, there's no intro, shimmer or breathing.

## Source files
- `source/`: the original photos (`original.jpg` = night, `-2` subway, `-3` rooftop, `-4` stage)
- `prep/mask*-a.png`, `prep/mask*-b.png`: people masks (made with SAM point prompts via `rembg`)
- `prep/depth-*.png`: raw depth maps from `scripts/depth.py`
- The depth model itself (`.models/depth_anything_v2_vits_dynamic.onnx`, ~95 MB) is not committed. It comes from
  https://github.com/fabio-sim/Depth-Anything-ONNX/releases (v2.0.0).
- Python: `pip install rembg[cpu] onnxruntime opencv-python-headless scipy pillow`

## Music player (prototype)

`<music-player>` (`src/music-player.js`) is a small pill in the bottom-left corner of the home
page, appearing once you scroll past the hero: play/pause, the song's title, a thin gold progress line; clicking the title opens the list.
The songs are `<li>` rows inside it in `index.html` (`data-src`, optional `data-cover` and
`data-note`). Nothing loads or plays until someone presses play; lock-screen and media keys work.
The audio in `public/audio/` is placeholder tones for now. Where the real files should live and
how they stream is worked out in issue #7.
