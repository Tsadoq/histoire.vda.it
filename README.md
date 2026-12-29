# histoire.vda.it
Repository for the histoire.vda.it website. History, culture and information about Aosta Valley

## Build and test

This needs Node and [uv](https://docs.astral.sh/uv/).

```sh
npm ci
npm run data   # downloads the newest dataset and writes public/data/
npm run build
```

`public/data/` is not in git, and the build and `npm run test:component` stop without it. Run `npm run data` again after a change in `data/`, `pictures/` or `src/texts/`; `npm run data -- --dataset toponyms.json` uses a local file in place of the download.

## Licence

Required Notice: Copyright Matteo Villosio (https://histoire.vda.it)

The code, texts and design of this site are under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use needs an agreement: write to mail@histoire.vda.it.

The licence does not cover these files, which keep their own:

| Files | Licence |
| --- | --- |
| `public/data/names.json`, `public/data/explanations/`, `public/data/families.json`, `data/tests/accepted-positions.json`, `data/tests/accepted-families.json`: place names, their positions, heights and explanations, and groups of names that come from the same word | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `public/data/heights.bin`, `tests/component/heights.png`: ground heights | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `pictures/input/`, `pictures/accepted/`, `src/pictures/`: relief, lines, castles, summits and places | ODbL 1.0, CC BY 4.0 and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), file by file in [`pictures/README.md`](pictures/README.md); the legend places have no recorded licence |
| `src/fonts/`, `public/data/geologica.woff2`: Geologica | [SIL Open Font License 1.1](src/fonts/OFL.txt) |

The credits page of the site names the source of each.
