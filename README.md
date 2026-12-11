<h1 align="center">MuScriptor Demo</h1>

<p align="center">
  <b>Hear a song the way a transcription model hears it, then re-voice it from inside the model's mind.</b>
</p>

<p align="center">
  <a href="https://muscriptor-demo.csvillela1.workers.dev/"><img src="https://img.shields.io/badge/%E2%96%B6%20%20Try%20the%20live%20demo-muscriptor--demo-111111?style=for-the-badge" alt="Try the live demo"></a>
</p>

<p align="center">
  <a href="https://muscriptor-demo.csvillela1.workers.dev/"><img src="assets/demo.webp" alt="The demo in action: a map of 18,703 instrument sounds rotating and morphing through the network's layers, with a song's tracks placed on it" width="100%"></a>
</p>

<p align="center"><sub>The map of 18,703 instrument sounds as MuScriptor hears them, morphing through the network's layers. · <a href="assets/demo.mp4">Full-quality video</a></sub></p>

## What is this?

[MuScriptor](https://github.com/muscriptor/muscriptor) is Kyutai's model for multi-instrument music transcription:
give it a recording and it writes the notes of every instrument, and names each instrument as it goes. To name
an instrument, the model has to form its own internal sense of what that instrument *sounds like*.

This demo makes that internal sense visible and playable. It plays 18,703 instrument sounds to MuScriptor, reads
the model's hidden state at the exact moment it is about to name the instrument, and lays those states out as a
3D map. Sounds the model hears as similar sit close together. Then it lets you **use** that map: a song's
transcribed tracks are placed on it, and moving a track across the map changes the sound it plays with. Every
choice you make is a choice made in MuScriptor's own representation of timbre.

## How to use it

1. **Open the [live demo](https://muscriptor-demo.csvillela1.workers.dev/) and press play.** MuScriptor's
   transcription appears as a piano roll, one lane per instrument, in sync with the original recording. Pick
   another song from the menu next to the play button.
2. **Blend.** The *Original ↔ MuScriptor* slider fades between the recording and the transcription played back
   with the sounds on the map. *M* and *S* mute or solo a track.
3. **Explore the map.** Drag to orbit, scroll to zoom. Turn on *Hover sample sound* and hover any point to hear
   it. Each ring is one of the song's tracks, sitting on the sound it currently plays.
4. **Re-voice a track.** Drag its ring onto any other sound. The track now plays with that timbre.
5. **Let the model choose.** Open a track's panel (the button after *M* and *S*):
   - **Fixed**: one sound for the whole song.
   - **Walk**: the track wanders from sound to neighbouring sound, so its timbre keeps drifting as the song plays.
   - **A to B**: pick a second sound; the track glides from one to the other through the sounds the model places
     in between.
   - **Random**: every bar gets a new sound.
   - **Only from** limits Walk, A to B and Random to the instrument groups you pick.
6. **Change layers.** The *Layer* buttons (1, 3, 5, 7, 10, 13) show what each depth of the network holds, and
   *Auto* tours them. *Map 1* and *Map 2* are two layouts of the same sounds.
7. **Look inside.** *Inside MuScriptor* opens an animated diagram of the model. *Watch MuScriptor write* steps
   through the decoder writing a note token by token; *How the map is made* animates how the map is built.

<table>
  <tr>
    <td width="50%"><img src="assets/hero.png" alt="The full page: a song's tracks placed on the map, with the piano roll"></td>
    <td width="50%"><img src="assets/tracks.png" alt="The piano roll with a hi-hat track set to Walk"></td>
  </tr>
  <tr>
    <td align="center"><sub>A song's tracks, each placed on the sound it plays</sub></td>
    <td align="center"><sub>Each track has its own sound mode: here, a hi-hat on Walk</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/inside.png" alt="The Inside MuScriptor diagram, with the map on layer 1"></td>
    <td width="50%"><img src="assets/second-map.png" alt="Map 2, a second layout of the same sounds"></td>
  </tr>
  <tr>
    <td align="center"><sub><i>Inside MuScriptor</i>, with the map on layer 1</sub></td>
    <td align="center"><sub>Map 2: a second layout of the same sounds</sub></td>
  </tr>
</table>

## How it works

**Listening the way the model listens.** We built a large library of instrument sounds from soundfonts,
synthesizers and recorded instruments, and played each one to MuScriptor as a short musical phrase. While the
model decodes, we capture its internal state at the moment it is about to name the instrument: it has listened,
and is about to decide what it heard. That state is read at several depths of the network.

**Cleaning the library with the model's own ears.** Sound collections often repeat the same samples under new
names. Sounds that MuScriptor itself hears as identical are merged into one, and a few isolated outliers are left
out, leaving 18,703 distinct sounds.

**From hidden states to a map.** The states are reduced to a 3D map in which sounds the model hears as similar
sit close together. The colours come from the model too: points of similar colour are close in its
representation even where the 3D view sets them apart. There is one map per depth of the network, aligned so
that switching layers morphs smoothly instead of jumping.

**What the map reveals about timbre.**

- **The instrument decides the island.** Sounds of the same instrument family gather in the same region.
- **Inside an island, sounds are arranged by how they sound.** Neighbours in the model tend to be neighbours by ear.
- **The model knows more than it is told.** Only the broad instrument family is given to it, yet sounds of the
  same specific instrument end up together.
- **Islands that sound alike sit close.** The distance between regions follows how alike they sound.
- **Depth changes the picture.** Early layers split sounds into tight clusters by instrument; deeper layers blend
  them and bring out finer timbre detail. The last layer is where real songs' tracks land among library sounds of
  their own instrument, which is how a song can be placed on the map.

**Songs, navigation and playback.** Songs are transcribed offline with MuScriptor, and each track is placed among
the sounds closest to it on the map, which gives it its starting sound. Walk and A to B move through the sounds'
nearest neighbours, step by step. Each note is played from pre-rendered samples of its sound, with no pitch
shifting.

Everything runs client-side. The data (maps, sampler packs, songs) is served as static files from Cloudflare R2
through a small Worker.

**Built with** TypeScript, React, three.js (custom point shaders), Tone.js / Web Audio, Zustand and Vite, deployed
on Cloudflare Workers.

## Run it locally

Requires Node 20+.

```bash
cd web
npm ci
npm run check   # typecheck, lint, schema/type sync, tests
npm run dev     # http://127.0.0.1:5188
```

`npm run dev` serves the exported data from `$MUSCRIPTOR_DATA/export/` under `/data/`. The data itself is not
part of this repository.

<details>
<summary>Repository layout and deployment</summary>

```
web/
  src/engine/      framework-free engines: audio, map renderer, graph navigation, re-voicing
  src/data/        loaders and validators for the exported data
  src/app/, src/features/, src/store/, src/ui/
                   the React page
  worker/index.js  Cloudflare Worker: serves the page and the R2 data bucket at /data/
contracts/
  jsonschema/      JSON Schemas for the exported data (TypeScript types are generated from them)
  fixtures/        small synthetic data the tests run against
```

Deploy (requires an R2 bucket bound as `DATA` in `web/wrangler.jsonc`):

```bash
cd web
VITE_EXPORT_BASE=/data npm run build
npx wrangler deploy
```

</details>

## Open sound sources

Sound sources used in the demo that are released under open licences:

| Source | Author | Licence |
|---|---|---|
| [Karoryfer Bear Sax](https://github.com/sfzinstruments/karoryfer.bear-sax) | karoryfer | CC0 |
| [Karoryfer Bigcat Cello](https://github.com/sfzinstruments/karoryfer-bigcat.cello) | karoryfer-bigcat | CC0 |
| [Karoryfer Emilyguitar](https://github.com/sfzinstruments/karoryfer.emilyguitar) | karoryfer | CC0 |
| [Karoryfer War Tuba](https://github.com/sfzinstruments/karoryfer.war-tuba) | karoryfer | CC0 |
| [Surge XT factory patches](https://github.com/surge-synthesizer/surge) | Surge Synth Team | GPL-3.0 |
| [TinySOL](https://zenodo.org/records/3685367) | IRCAM (Cella et al.) | CC BY 4.0 |
| [University of Iowa Musical Instrument Samples](https://theremin.music.uiowa.edu/MIS.html) | University of Iowa Electronic Music Studios | Free to use, no restrictions |
| [Versilian Community Sample Library](https://github.com/sgossner/VCSL) | Versilian Studios | CC0 |
| [VocalSet](https://zenodo.org/records/1193957) | Wilkins et al. | CC BY 4.0 |
| [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | Versilian Studios | CC0 |

<details>
<summary>77 openly licensed soundfonts, from <a href="https://musical-artifacts.com">Musical Artifacts</a></summary>

**Public domain**

- [005.6mg Aspirin Stereo V1.2 Bank](https://musical-artifacts.com/artifacts/1808), Uknown Creator
- [airfont 380Final](https://musical-artifacts.com/artifacts/635), Milton Paredes, mpj factory studios
- [DSoundFont](https://musical-artifacts.com/artifacts/704), strix Soundfont Team
- [EAWpats the soundfont](https://musical-artifacts.com/artifacts/3101), jamisson tavares
- [Florestan Basic GM GS](https://musical-artifacts.com/artifacts/400), Nando Florestan
- [General MIDI 64 1.6](https://musical-artifacts.com/artifacts/7347), Unknown
- [GeneralTrash Soundfont](https://musical-artifacts.com/artifacts/1136), Alif Maharendra Sihombing
- [Gremlin GS V1.0 Bank](https://musical-artifacts.com/artifacts/7316), Oscar Francis
- [Harfe Soft GM](https://musical-artifacts.com/artifacts/7349), Unknown
- [Hi-Fi Toy Keyboard (WIP - 0.3.7)](https://musical-artifacts.com/artifacts/5852), NeoSF2
- [Hyper-VSC SF-GS v2](https://musical-artifacts.com/artifacts/7303), Unknown
- [KaraOke_King_v2 (Kingdom_Soundfont)](https://musical-artifacts.com/artifacts/9935), SMARTCALWORX
- [Mini Groove 88](https://musical-artifacts.com/artifacts/7297), Unknown
- [Music Man GM GS V1.0](https://musical-artifacts.com/artifacts/7320), Unknown
- [Neo Orchestra HQ Realistic SoundFont (2026/2027)](https://musical-artifacts.com/artifacts/8582), NeoSF2, concept by Simone Piervergili
- [PH-GM](https://musical-artifacts.com/artifacts/7340), Unknown
- [RowSharp GM](https://musical-artifacts.com/artifacts/7511), Roe_2012, Romphonix Club, OnuteWORLD Server Ltd.
- [Sinfonia GM 3](https://musical-artifacts.com/artifacts/7321), Jeremy Dimmick
- [synthetic soundfont 1.0](https://musical-artifacts.com/artifacts/1655), Piotr Grochowski
- [Synthgmgs.sf2](https://musical-artifacts.com/artifacts/3900), RGV
- [TimGM6mb v1.1](https://musical-artifacts.com/artifacts/10324), Tim Brechbill
- [Ultimate 26b GM](https://musical-artifacts.com/artifacts/7344), Unknown
- [Ultra GM Plus](https://musical-artifacts.com/artifacts/7312), Shane Marsh
- [Xiaod Bank Soundfont](https://musical-artifacts.com/artifacts/362), Xiaod
- [Yvan Janet's GM](https://musical-artifacts.com/artifacts/7310), Yvan Janet

**CC BY**

- [CalculatorSF GM](https://musical-artifacts.com/artifacts/2880), stgiga, sleaf, Marcel J. Therrien, JS121, evnchn, [nowanonymous]
- [Classic Freepats GUTS GM](https://musical-artifacts.com/artifacts/3829), Eric A. Welsh
- [E-mu Proteus GM Soundfont](https://musical-artifacts.com/artifacts/3123), Levi Diniz, Milton paredes, Mpj factory studios and e-mu systems
- [FluidR3_GM.sf2 Professional](https://musical-artifacts.com/artifacts/738), Frank Wen
- [FPD98](https://musical-artifacts.com/artifacts/1116), Dekyo Ongen
- [JJazzLab SoundFont.sf2](https://musical-artifacts.com/artifacts/1036), JL
- [Roland/Casio/Iori Hosokawa SF2](https://musical-artifacts.com/artifacts/5409), Timothy726
- [Zetafone LT-1200 Bank](https://musical-artifacts.com/artifacts/7935), Roe_2012, Zetafone
- [ZingPlay SF2!](https://musical-artifacts.com/artifacts/4882), VNG Corporation

**CC BY 3.0**

- [8MBGMGS (UNOFFICIAL)](https://musical-artifacts.com/artifacts/4745), E-mu/Creative, with the GS presets added by me, Caed
- [A320U.sf2](https://musical-artifacts.com/artifacts/5906), Denemo from Github: denemo/soundfonts/A320U.sf2 at master
- [Alex's gm soundfont version 1.3](https://musical-artifacts.com/artifacts/1390), High quality sfs
- [Arachno Soundfont "Albatwo MOD"](https://musical-artifacts.com/artifacts/3566), Maxime Abbey (A little Anemic Without Orchestra Edit)
- [Casio CTK-230 (1994) Soundfont](https://musical-artifacts.com/artifacts/4810), Casio
- [Chaos V20 Soundfont](https://musical-artifacts.com/artifacts/4469), Mildanner
- [Daindune's Montage](https://musical-artifacts.com/artifacts/823), Daindune
- [E3Kay's Roland Juno-60 Soundfont v2.0](https://musical-artifacts.com/artifacts/1172), E3Kay
- [General808 GM Soundfont](https://musical-artifacts.com/artifacts/844), ZmeyKolbasnik
- [GMGSx.SF2](https://musical-artifacts.com/artifacts/841), Developers on SynthFont
- [Heavy Metal soundfont (GM Upgrade with percussion)](https://musical-artifacts.com/artifacts/2978), JGC and Duwindu Tharinda Perera
- [Leapster](https://musical-artifacts.com/artifacts/1669), iusmaker777
- [LG G5400 SoundFont (aka Casio Mobile, OKI ML2870)](https://musical-artifacts.com/artifacts/3490), © OKI, Casio, 2003;
- [MagicSF (Soundfont) Jampea](https://musical-artifacts.com/artifacts/8863), Jampea
- [MakeMusic Finale GM soundfont](https://musical-artifacts.com/artifacts/3474), MakeMusic
- [MiniBAE Default Patches](https://musical-artifacts.com/artifacts/831), Beatnik Inc.
- [Miscellaneous (Realistic and high quality GM/GS soundfont)](https://musical-artifacts.com/artifacts/1097), Miscellaneous
- [Musescore General HQ Soundfont (.sf2 Converted)](https://musical-artifacts.com/artifacts/3001), Frank Wen, Michael Cowgill, S. Christian Collins
- [Oscilloscope (All instruments + Drums)](https://musical-artifacts.com/artifacts/5982), kabss90
- [Papelmedia GM 2007](https://musical-artifacts.com/artifacts/2712), Papelmedia
- [Patcharapon_HNY2023](https://musical-artifacts.com/artifacts/2597), Patcharapon Marawang
- [Phoenix GM v2.1 Final](https://musical-artifacts.com/artifacts/1356), Jexu
- [Reality GM/GS FalcoMod](https://musical-artifacts.com/artifacts/6003), FalcoMod
- [Roland JV-1080 Soundfont (Beta)](https://musical-artifacts.com/artifacts/1373), VentusArranger
- [SGM Soundfont](https://musical-artifacts.com/artifacts/855), SonicLover 19
- [Sinfon36Plus.sf2](https://musical-artifacts.com/artifacts/857), Anugrah Pratama
- [Soundfont for remix with random samples](https://musical-artifacts.com/artifacts/3041), wqpeg

**CC BY-SA**

- [Gnusmas GM Soundfont v2.01](https://musical-artifacts.com/artifacts/1098), Heinrich Zhao
- [NanoGM](https://musical-artifacts.com/artifacts/9683), SG studio
- [Realistic SF V2: Libre GS Edition](https://musical-artifacts.com/artifacts/1057), SonicLover 20, sleaf, stgiga

**WTFPL**

- [19kb](https://musical-artifacts.com/artifacts/1396), Cab
- [Legacy Fabricio Soundfont](https://musical-artifacts.com/artifacts/2185), Fabricio
- [RegalHyperus' Multisource Soundfont](https://musical-artifacts.com/artifacts/7971), RegalHyperus and way too many other sources
- [Roland GS Wavetable Redux](https://musical-artifacts.com/artifacts/7172), NHP
- [Roland SC-88 (Full Version)](https://musical-artifacts.com/artifacts/538), Mr.Sanic
- [stin soundfont 2](https://musical-artifacts.com/artifacts/2003), High CPU / stin
- [The Mega Musical Soundfont](https://musical-artifacts.com/artifacts/5002), SandisBergvalds2008
- [Ubuntu GM SoundFont](https://musical-artifacts.com/artifacts/5637), Canonical Ubuntu
- [Yamaha PSR-400/500 soundfont](https://musical-artifacts.com/artifacts/3137), octopus_music, JolykYa

**GPL**

- [Wingroove](https://musical-artifacts.com/artifacts/2758), Original software developed by H. Nakayama - Converted/Fixed/Optimized to Soundfont by DjTony81

**GPL-3.0**

- [BalancedGM 1](https://musical-artifacts.com/artifacts/2993), sleaf

**Free Art License 1.3**

- [DREAM SAM2634](https://musical-artifacts.com/artifacts/8932), DREAM S.A.S
- [MIDDLE EAST INSTRUMENTS VERSION 1.0](https://musical-artifacts.com/artifacts/946), SADOT

</details>

## Credits

MuScriptor is by Kyutai: [paper](https://arxiv.org/abs/2607.08168) ·
[code](https://github.com/muscriptor/muscriptor) ·
[models](https://huggingface.co/MuScriptor/muscriptor-small).
This demo was designed and built by Caio Villela.
