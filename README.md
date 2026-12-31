# histoire.vda.it
Repository for the histoire.vda.it website. History, culture and information about Aosta Valley

## Build and test

This needs Node and [uv](https://docs.astral.sh/uv/), and `npm test` also needs [jq](https://jqlang.org/).

```sh
npm ci
npm run data
npm run build
```

`npm run data` downloads the newest dataset and writes `public/data/`, which is not in git; the build, `npm test`, `npm run test:component` and `npm run test:e2e` stop without it. Run it again after a change in `data/`, `pictures/`, `src/pictures/hours/` or `src/texts/`; `npm run data -- --dataset toponyms.json` uses a local file in place of the download.

The site has four levels of tests:

| Command | What it tests | At most |
| --- | --- | --- |
| `npm test` | the code without a browser: calculations, scripts and workflows | |
| `npm run test:component` | one part of a page at a time, in a browser on a local build | 100 tests |
| `npm run test:e2e` | what a visitor comes for, from page to page | 30 tests |
| `npm run test:smoke` | that the pages come from this commit, without a browser | |

`npm test` fails when one of the two suites has more tests than that: a new test takes the place of one that matters less. Each of them runs once, on a desktop screen in Chromium or, with the tag `@phone`, on a phone screen in WebKit. `npm run test:component:swapped` changes the two browsers over, as every night, so a component test has to pass in both. More options for Playwright go after `--`, such as `npm run test:component -- -g credits` for the tests with that word in their name.

`npm run test:e2e` also fails when the home page, the names page, the page on the hours or the page on the sea of clouds downloads too much as it opens, and lists its files by size: make the largest smaller, or load it only when the visitor needs it.

## What runs when

| When | What |
| --- | --- |
| Pull request | the code checks, the unit tests and the component tests; then the build is uploaded, and the smoke tests run on it at an address of its own. A change of only Markdown files gets no component tests. |
| After a merge, a new dataset release, or by hand: "Live site" | the version goes online, then the smoke tests, the end-to-end tests and [the look at the changed pages](#the-look-at-the-changed-pages) run on histoire.vda.it, one after the other. If one of them does not pass, the next does not start, the version before comes back and the run is red. |
| Every night, or by hand: "Night" | the component tests on `main` with the newest dataset, each in the other of the two browsers. GitHub sends a mail when they fail. |

GitHub switches the night run off after 60 days without activity in the repository; "Enable workflow" on its page under "Actions" switches it on again.

## The look at the changed pages

When a new version has passed the end-to-end tests on histoire.vda.it, `scripts/inspect.ts` takes pictures of the pages that changed since the version before, on a desktop and a phone, and asks Claude Sonnet for visible faults: cut text, a missing part, an overlap, unreadable text. A change to code that all pages share touches every page; a new dataset release alone touches none.

No key is stored for this. The script shows Claude a token in which GitHub states the repository and the branch, and gets access for a few minutes ([Workload Identity Federation](https://platform.claude.com/docs/en/manage-claude/wif-providers/github-actions)). In the [Claude Console](https://platform.claude.com) this needs an issuer for GitHub Actions, a service account, a workspace of its own with a monthly spend limit, and a federation rule that accepts only the branch `main` of this repository (`repo:Tsadoq@28503469/histoire.vda.it@1514181075:ref:refs/heads/main`), with the audience `https://api.anthropic.com` and the scope `workspace:inference`, which allows calls to the models and nothing else. The rule must be for that one workspace: with a rule for all, the workflow could choose another, where the limit does not hold. Four repository variables, which are not secret, name them:

| Variable | Content |
| --- | --- |
| `ANTHROPIC_FEDERATION_RULE_ID` | the id of the rule, `fdrl_…` |
| `ANTHROPIC_ORGANIZATION_ID` | the id of the organization in the Claude Console |
| `ANTHROPIC_SERVICE_ACCOUNT_ID` | the id of the service account, `svac_…` |
| `ANTHROPIC_WORKSPACE_ID` | the id of the workspace, `wrkspc_…` |

A branch that is not merged cannot spend money on Claude, because the sign-in accepts only `main`. The code on `main` can, up to the limit of the workspace, and so can the code of every npm package that the job `look` installs, because GitHub gives the right to sign in to a whole job, not to one step.

A look at every page sends 105 pictures and costs about 42 cents. When it finds faults, the second look costs again, so a run can reach about 1 dollar. These prices are calculated, not measured.

- Red: two looks found the same kind of fault in the same picture, or a page did not open. The message names the page, and the version before comes back. Correct the fault; if there is none, use "Re-run all jobs".
- A notice: only one look found the fault. The version stays online; open the page and see for yourself.
- A warning: the look did not take place or did not finish, for example because the sign-in failed, the monthly limit is spent or the service failed. The version stays online, and the message says why.

When a page gets a part that looks odd on purpose, describe it in the instructions in the script, or Claude may report it. The script does not click: a part that opens only then, such as a panel, the note of a place or the text on how a sea of clouds forms, or the flight to the page on the hours, is not in the pictures until the script opens it. Nor does it scroll inside a page that fills the screen: the last line of the page on the hours is in no picture. A new file that only some pages use can go into the list at the top of the script; until then a change to it touches every page.

## The still pictures of the maps

The names page and the page on the sea of clouds show a still picture until their 3D map is drawn. It is a photo of the map's own first frame without the names, so that nothing jumps when the map takes its place.

Take the pictures again after a change to the view, the ground or the colours of the map (`src/map/`, `relief` or `river` in `src/pictures/`). Those of the sea of clouds also need it after a change to its clouds or opening views (`src/clouds/`), to the raised heights (`data/clouds.py`) or to `src/pictures/clouds-high-1700.avif`: they are cut to have as much room around the valley as this picture of the home page. Commit the four files `src/pictures/map-*` and the seven `src/pictures/clouds-map*`:

```sh
npx playwright install chromium   # once
npm run data                      # when public/data/ is missing or old
npm run still
```

If the empty part at the top of the picture of the names page has changed, correct `--empty` in `src/map/map.css`.

## The page on the hours

`/it/heure-sur-les-montagnes/`, with the same path in `fr` and `en`, shows the mountains as one sees them from five places and the sun over them on any day, to compare the hour in a peak's name with the time at which the sun is over it. The browser calculates the sun (`src/hours/sun.ts`). `#lieu=saint-pierre` at the end of the address opens another place than Aosta.

| Files | Made by |
| --- | --- |
| `src/pictures/hours/`: the picture and the horizon of each place | `uv run python pictures/skyline.py`, from the terrain; the places are listed in it |
| `public/data/hours/`: the peaks of each place, from the dataset | `npm run data`; `data/hours.py` lists the peaks, and stops when a peak named after an hour is not on its skyline |
| `src/hours/stars.json`: the stars of the night | `uv run data/stars.py` |
| `src/flight/ground.bin`, `light.avif`, `meta.json`: the ground of the flight | the commands in [`pictures/README.md`](pictures/README.md) |

All but `public/data/` are in git. `uv run pytest pictures` draws the skylines again and compares them with the committed ones, and their horizons with `pictures/accepted/`.

From the home page the view flies from the model of the valley down to Aosta. Only this way loads the files of the flight. There is no flight with reduced motion or without WebGL2, or when it cannot start within 2.5 seconds; a tap, a key or a new width of the window ends it.

## The page on the sea of clouds

`/it/mer-de-nuages/`, with the same path in `fr` and `en`, shows the model of the valley in a sea of clouds, and which peaks, towns and villages are above it. A slider sets the cloud top from 300 to 4,800 m; the page opens at 1,500 m, and `#2700` at the end of the address opens it at 2,700 m. The browser draws the clouds (`src/clouds/clouds.ts`).

| Files | Made by |
| --- | --- |
| `public/data/above.json`: the peaks, towns and villages, and the share of land above each cloud top | `npm run data`, from the dataset and the terrain (`data/clouds.py`) |
| `public/data/raised-heights.bin`: the ground of the model, raised or lowered at these places to their known height | the same, which prints the places that stay off their height |
| `src/pictures/clouds-map*`: the still pictures of the map | `npm run still`, see [above](#the-still-pictures-of-the-maps) |

All but `public/data/` are in git. [`docs/clouds-sources.md`](docs/clouds-sources.md) names the sources of the data and of the text on how a sea of clouds forms.

From the home page the valley in the clouds grows into the model of this page: the browser moves the picture of the one onto the still picture of the other. It does not with reduced motion, or where the browser cannot do this.

## Put it online

The site is a Cloudflare Worker: the built pages in `dist/`, and `worker/index.ts` for the redirect from `/` and for the 404 page of an address without a language.

```sh
npm run build
npx wrangler login
npx wrangler deploy
```

The last command makes `dist/` public at once and prints the address. `npx wrangler deploy --dry-run` shows what would be uploaded and needs no account.

The GitHub workflow for pull requests uploads each tested build to Cloudflare as a version with an address of its own. That address is public; the site itself does not change. This workflow and "Live site" need these two repository secrets; "Live site" also needs the variables for [the look at the changed pages](#the-look-at-the-changed-pages):

| Secret | Content |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | the id of the Cloudflare account that holds the Worker |
| `CLOUDFLARE_API_TOKEN` | a Cloudflare account API token with the role `Editor` for this one Worker |

That role can upload a version, put it online, go back to an older one, and connect the Worker to other storage of the account. It cannot create a Worker or change its domain. Everyone who can push a branch to this repository can use the token, also to put a version online before a merge.

GitHub gives no secrets to a pull request from a fork or from Dependabot, so its run stops before the upload. To run all checks of a pull request on it, first read the whole change, above all `.github/`, `scripts/`, `package.json`, the lock files, `wrangler.jsonc` and everything that the build and the tests run: from the next step on, its code runs with the token. Then push the commits of a fork to a new branch of this repository and open a pull request from it; on a branch of Dependabot, push a commit of your own.

"Live site" takes the version that passed its tests in the pull request. If there is none for exactly these files and the newest dataset release, it first builds `main` and runs the checks of a pull request again.

The same workflow starts when the [dataset](https://github.com/Tsadoq/aosta-valley-toponyms) publishes a stable release, and by hand on `main`: with "Run workflow" on its page under "Actions", or with `gh workflow run live.yml --ref main`.

The dataset's repository starts it with its secret `SITE_ACTIONS_TOKEN`: a fine-grained personal access token for this repository only, with the permission "Actions: Read and write" and no other. Among other things it can start, cancel and delete runs, approve waiting runs of pull requests from forks, and switch workflows off; it cannot push code or read secrets. Everyone who can push a branch to the dataset's repository can use it. When it has expired, the workflow "Update the site" there turns red and the site stays as it is: store a new token under the same name and start that workflow again.

When a dataset release has lost more than 2% of the places that are online, "Live site" ends red at the step "Get the newest dataset" and opens a pull request that lists the missing names. To accept the loss, press "Approve workflows to run" there, wait for the check and merge. To say no, close it; you can still reopen and merge it later. Until it is merged, or a newer stable release has the places again, nothing new goes online, and the checks of other pull requests fail. If the job `ask-about-loss` is red too, no pull request was opened: check that "Allow GitHub Actions to create and approve pull requests" is on in the repository's settings, under "Actions", "General", and start "Live site" again.

When a run of "Live site" is red or cancelled, look at its job `go-back`:

- Skipped: nothing went online.
- Green: the site shows the version before again or never left it, or another start has put a version online since.
- Red, cancelled or missing: the new version can still be online without having passed its tests. `npx wrangler deployments list --json` shows which versions were online, the newest at the bottom, and `npx wrangler rollback <id>` goes back to one, normally the second `version_id` from the bottom. Do this before you start "Live site" again: a new run goes back to what it finds online.

If the cause is gone by itself, such as a lost connection, start the run again with "Re-run all jobs", not with "Re-run failed jobs". Otherwise merge a correction. Until then, every new start of "Live site" puts the same fault online for the minutes of its tests.

## Licence

Required Notice: Copyright Matteo Villosio (https://histoire.vda.it)

The code, texts and design of this site are under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use needs an agreement: write to &#109;&#97;&#105;&#108;&#64;&#104;&#105;&#115;&#116;&#111;&#105;&#114;&#101;&#46;&#118;&#100;&#97;&#46;&#105;&#116;.

The licence does not cover these files, which keep their own:

| Files | Licence |
| --- | --- |
| `public/data/names.json`, `public/data/explanations/`, `public/data/families.json`, `data/tests/accepted-positions.json`, `data/tests/accepted-families.json`: place names, their positions, heights and explanations, and groups of names that come from the same word | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `public/data/hours/`: an extract of the dataset for the page on the hours, with the peaks on the skylines and their horizons | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); the angles and horizons come from the terrain ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) |
| `public/data/above.json`, `public/data/raised-heights.bin`: for Mare di nubi, the peaks, towns and villages with their positions and heights, the share of land above each cloud top, and ground heights raised or lowered at these places | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); the heights and the shares of land come from the terrain ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) |
| `src/hours/stars.json`: positions and magnitudes of stars | [CC BY-SA 4.0](src/hours/stars.LICENSE.md) |
| `src/flight/ground.bin`, `src/flight/light.avif`, `src/flight/meta.json`: ground heights, the light on them and where the eye stands, for the flight from the home page | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `public/data/heights.bin`, `tests/component/heights.png`: ground heights | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `pictures/input/`, `pictures/accepted/`, `src/pictures/`: relief, lines, castles, summits and places | ODbL 1.0, CC BY 4.0 and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), file by file in [`pictures/README.md`](pictures/README.md); the legend places have no recorded licence |
| `src/fonts/`, `public/data/geologica.woff2`: Geologica | [SIL Open Font License 1.1](src/fonts/OFL.txt) |

The credits page of the site names the source of each.

The built code also holds packages by others. The build writes their licences to `/licences.txt`, which the credits page links to.
