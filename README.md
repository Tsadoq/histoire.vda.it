# histoire.vda.it
Repository for the histoire.vda.it website. History, culture and information about Aosta Valley

## Build and test

This needs Node and [uv](https://docs.astral.sh/uv/), and `npm test` also needs [jq](https://jqlang.org/).

```sh
npm ci
npm run data
npm run build
```

`npm run data` downloads the newest dataset and writes `public/data/`, which is not in git; the build and `npm run test:component` stop without it. Run it again after a change in `data/`, `pictures/` or `src/texts/`; `npm run data -- --dataset toponyms.json` uses a local file in place of the download.

`npm run test:e2e` fails when a page downloads too much as it opens, and lists its files by size: make the largest smaller, or load it only when the visitor needs it.

## The still picture of the map

The names page shows a still picture until its 3D map is drawn. It is a photo of the map's own first frame, so that nothing jumps when the map takes its place. After a change to the view, the ground or the colours of the map (`src/map/`, `relief` or `river` in `src/pictures/`), take it again and commit the four files `src/pictures/map-*`:

```sh
npx playwright install chromium   # once
npm run data                      # when public/data/ is missing or old
npm run still
```

## Put it online

The site is a Cloudflare Worker: the built pages in `dist/`, and `worker/index.ts` for the redirect from `/` and for the 404 page of an address without a language.

```sh
npm run build
npx wrangler login
npx wrangler deploy
```

The last command makes `dist/` public at once and prints the address. `npx wrangler deploy --dry-run` shows what would be uploaded and needs no account.

The GitHub workflow for pull requests uploads each tested build to Cloudflare as a version with an address of its own. That address is public; the site itself does not change. The workflow needs two repository secrets:

| Secret | Content |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | the id of the Cloudflare account that holds the Worker |
| `CLOUDFLARE_API_TOKEN` | a Cloudflare account API token with the role `Editor` for this one Worker |

That role can upload a version, put it online, go back to an older one, and connect the Worker to other storage of the account. It cannot create a Worker or change its domain. Everyone who can push a branch to this repository can use the token, also to put a version online before a merge.

GitHub gives no secrets to a pull request from a fork or from Dependabot, so its run stops before the upload. To test it in full, first read the whole change, above all `.github/`, `package.json`, the lock files, `wrangler.jsonc` and everything that the build and the tests run: from the next step on, its code runs with the token. Then push the commits of a fork to a new branch of this repository and open a pull request from it; on a branch of Dependabot, push a commit of your own.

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
