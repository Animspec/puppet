# Changelog

Every published version of `@animspec/puppet`, newest first. Each version is one git tag (`v<version>`) and one npm
release, published by `.github/workflows/publish.yml` with provenance.

## 0.1.1 — 2026-12-21

The first version published from a tag by `.github/workflows/publish.yml`, with npm provenance. It draws exactly what
0.1.0 draws.

- `publishConfig` no longer sets `provenance`, so a manual `npm publish` works; tag releases still publish with
  provenance.
- A spec names the plugin version exactly: change `plugins.puppet.version` from `0.1.0` to `0.1.1`.

## 0.1.0 — 2026-12-21

The first release: one painted image bent with bones, as the plugin primitive `ext:puppet/mesh` for animspec
`>=1.0.0 <2`.

- The image is laid on a grid mesh, and each mesh point follows the bones near it, weighted by distance.
- The triangles are filled by the package's own seamless rasteriser in plain JavaScript (spec 001), so every machine
  draws the same pixels.
- Cloth sway (spec 038 US2).
- Palette mapping outside creative mode, for `colour: palette` and in pixel mode, so the layer passes animspec's
  plugin verifier.
- Every frame is a closed form of time and the bound values: a frame rendered alone matches a full render, and
  repeat renders are byte-identical.
