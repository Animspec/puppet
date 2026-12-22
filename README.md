# @animspec/puppet

[![Verify](https://github.com/Animspec/puppet/actions/workflows/verify.yml/badge.svg)](https://github.com/Animspec/puppet/actions/workflows/verify.yml)

A plugin for [animspec](https://github.com/Animspec/animspec) that bends one painted image with bones, so a
character drawn as a single picture can breathe, nod and raise an arm without being cut into parts.

Try the [Character field guide](https://animspec.github.io/character-guide/) to watch five animated examples,
[place bones on your own PNG](https://animspec.github.io/character-guide/#rig) in the browser or
[download Pip’s starter kit](https://animspec.github.io/character-guide/pip-starter.zip) to render a loop locally.

It adds one primitive, `ext:puppet/mesh`. The image is laid on a grid mesh; each mesh point follows the bones near
it (weights fall off with distance to each bone), and the mesh's triangles are filled by the package's own
rasteriser, in plain JavaScript, so there are no seams between them and every machine draws the same pixels
([spec 001](docs/specs/001-raster.md)).
Every frame is a closed form of time and the bound values, so a frame rendered alone matches the same frame of a full
render, and repeat renders are byte-identical.

This is a plugin-tier package: it lives outside animspec core (roadmap item 038, spec 038) and loads through the
plugin slot.

> Status: 0.1.0, the first release on npm.

Outside creative mode, for `colour: palette`, and in pixel mode, the bent picture is mapped to the spec's palette
colours (as animspec's `image` does), so the layer passes animspec's plugin verifier on the same terms as core.

## Install

```sh
npm install animspec @animspec/puppet
```

Needs Node 22 or later and `animspec` `>=1.0.0 <2` (a peer dependency).

## Use

Register the plugin, then declare it and an image asset in the spec:

```ts
import { registerPlugin } from "animspec";
import puppet from "@animspec/puppet";
registerPlugin(puppet);
```

```json
{
  "assets": { "hero": { "sha256": "<sha256 of hero.png>", "width": 512, "height": 1024 } },
  "plugins": { "puppet": { "version": "0.1.0" } },
  "layers": [
    {
      "type": "ext:puppet/mesh",
      "asset": "hero",
      "bones": "spine 0.5 0.62 0.5 0.38 0.18 -;neck 0.5 0.38 0.5 0.3 0.08 spine;head 0.5 0.3 0.5 0.12 0.14 neck;arm 0.62 0.36 0.74 0.5 0.045 spine;fore 0.74 0.5 0.8 0.64 0.04 arm",
      "bind": { "r3": { "from": "osc", "wave": "sine", "period": 3, "out": [-55, 5] } }
    }
  ]
}
```

From the command line, with the CLI's `--plugin` flag:

```sh
npx animspec render spec.json --signal track.asft --creative --plugin ./node_modules/@animspec/puppet/dist/index.js --png out/
```

## Bones

`bones` is a list split by `;`. Each entry is `name x0 y0 x1 y1 radius parent`:

- `x0 y0` the bone's start and `x1 y1` its end, as fractions of the image's width and height;
- `radius` how far its pull reaches, as a fraction of the image height;
- `parent` the name of a bone listed earlier, or `-`.

Entry 1 to 8 get the pose params `r0`..`r7` (rotation about the bone's start, degrees,
positive clockwise, as animspec's `headAngle`) and `s0`..`s7` (stretch along the bone). A child bone moves with its
parent. Invalid entries are skipped, with their children; the layer never throws.

## Sway

Cloth or hair below a height sways on its own: set `swayFrom` (image-height fraction, default 0.6), one or two
frequencies `sway` and `sway2` (Hz, 0 = off) and `swayAmount` (image-width fraction, default 0.02). Nothing above
`swayFrom` moves; below it the offset grows with the square of the depth. It is a closed form of time, so any frame
renders on its own. Bind `swayAmount` to a signal feature to make it grow with the sound.

## Params

The full table is in animspec's
[spec 038 contract](https://github.com/Animspec/animspec/blob/main/specs/038-puppet-mesh/contracts/mesh-params.md).

## Limits

One drawing only: large moves smear, and whatever lies behind a limb in the picture moves with it. The mesh's outer
edge is not smoothed: art should have a transparent margin (most character art does). Wide art drawn at full
1080p height in creative mode is the costliest case (about 27 ms on a laptop). No new angles or
expressions. Several parts with draw order, swap slots and rig files are later proposals (animspec #251–#254).

## Develop

```sh
npm install
npm run verify   # build, unit tests, then repeat- and range-render checks through the animspec CLI
npm run fixture  # remake fixtures/ (an original, procedurally painted test figure)
```

## Licence

Apache-2.0.
