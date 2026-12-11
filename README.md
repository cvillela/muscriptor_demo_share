# MuScriptor Demo

A web demo for Kyutai's MuScriptor (audio → multi-instrument MIDI transcription). You play a song, see
MuScriptor's transcription as a piano roll, and re-voice each track by moving it across a map of about 30K
instrument sounds, laid out from MuScriptor's own hidden states.

Built by Caio Villela.

## What's here

```
web/                     the browser app (TypeScript, React, three.js, Tone.js)
  src/engine/            framework-free engines: audio, map renderer, graph navigation, re-voicing
  src/data/              loaders and validators for the exported data
  src/app/, src/features/, src/store/, src/ui/
                         the React page: instrument map, piano roll, player, "Inside MuScriptor" diagram
  worker/index.js        Cloudflare Worker: serves the built page and the data bucket at /data/
  wrangler.jsonc         Worker config (R2 bucket binding)
contracts/
  jsonschema/            JSON Schemas for the exported data (TypeScript types are generated from them)
  fixtures/              small synthetic data files the tests run against
```

The data the page reads (maps, navigation graph, sample packs, transcribed songs) is not in this repo. It is
produced offline and served as static files under `/data/`: `maps/`, `nav/graph/`, `packs/`, `points/`, `songs/`.

## Run

Node 20+.

```
cd web
npm ci
npm run check      # typecheck + lint + schema/type sync + tests
npm run dev        # http://127.0.0.1:5188, serves $MUSCRIPTOR_DATA/export/ under /data/
npm run build      # static build in dist/
```

## Deploy

The page is a static build plus a Cloudflare Worker that reads the data from a private R2 bucket
(binding `DATA`), with HTTP Range support:

```
cd web
VITE_EXPORT_BASE=/data npm run build
npx wrangler deploy
```
