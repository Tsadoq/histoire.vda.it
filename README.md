# histoire.vda.it
Repository for the histoire.vda.it website. History, culture and information about Aosta Valley

## Build and test

This needs Node and [uv](https://docs.astral.sh/uv/), and `npm test` also needs [jq](https://jqlang.org/).

```sh
npm ci
npm run data
npm run build
```

`npm run data` downloads the newest dataset and writes `public/data/`, which is not in git; the build, `npm test`, `npm run test:component` and `npm run test:e2e` stop without it. Run it again after a change in `data/`, `pictures/` or `src/texts/`; `npm run data -- --dataset toponyms.json` uses a local file in place of the download.

`npm run test:e2e` fails when a page downloads too much as it opens, and lists its files by size: make the largest smaller, or load it only when the visitor needs it.

## The look at the changed pages

At the end of a pull request's checks, `scripts/inspect.ts` takes pictures of the pages that the change touches, on a desktop and a phone, and asks Claude Sonnet for visible faults: cut text, a missing part, an overlap, unreadable text. A change to shared code touches every page.

No key is stored for this. The script shows Claude a token in which GitHub states the repository and the event, and gets access for a few minutes ([Workload Identity Federation](https://platform.claude.com/docs/en/manage-claude/wif-providers/github-actions)). In the [Claude Console](https://platform.claude.com) this needs an issuer for GitHub Actions, a service account, a workspace of its own with a monthly spend limit, and a federation rule that accepts only pull requests of this repository, with the audience `https://api.anthropic.com` and the scope `workspace:inference`, which allows calls to the models and nothing else. The rule must be for that one workspace: with a rule for all, a pull request could choose another, where the limit does not hold. Four repository variables, which are not secret, name them:

| Variable | Content |
| --- | --- |
| `ANTHROPIC_FEDERATION_RULE_ID` | the id of the rule, `fdrl_…` |
| `ANTHROPIC_ORGANIZATION_ID` | the id of the organization in the Claude Console |
| `ANTHROPIC_SERVICE_ACCOUNT_ID` | the id of the service account, `svac_…` |
| `ANTHROPIC_WORKSPACE_ID` | the id of the workspace, `wrkspc_…` |

Everyone who can push a branch to this repository can spend money on Claude, up to the limit of the workspace. So can the code of every npm package that the job `look` installs, because GitHub gives the right to sign in to a whole job, not to one step.

A look at every page sends 90 pictures and costs about 35 cents. When it finds faults, the second look costs again, so a run can reach about 95 cents. Each push to the pull request is a new run. These prices are calculated, not measured.

- Red: two looks found the same kind of fault in the same picture, or a page did not open. The message names the page. Correct the fault; if there is none, start the run again with "Re-run all jobs".
- A notice: only one look found the fault. It blocks nothing; open the page and see for yourself.
- A warning: the look did not take place or did not finish, for example because the sign-in failed, the monthly limit is spent or the service failed. It blocks nothing, and the message says why.

When a page gets a part that looks odd on purpose, describe it in the instructions in the script, or Claude may report it. The script does not click: a part that opens only then, such as a panel, is not in the pictures until the script opens it. A new file that only some pages use can go into the list at the top of the script; until then a change to it touches every page.

## The still picture of the map

The names page shows a still picture until its 3D map is drawn. It is a photo of the map's own first frame without the names, so that nothing jumps when the map takes its place. After a change to the view, the ground or the colours of the map (`src/map/`, `relief` or `river` in `src/pictures/`), take it again and commit the four files `src/pictures/map-*`:

```sh
npx playwright install chromium   # once
npm run data                      # when public/data/ is missing or old
npm run still
```

If the empty part at the top of the picture has changed, correct `--empty` in `src/names/App.css`.

## Put it online

The site is a Cloudflare Worker: the built pages in `dist/`, and `worker/index.ts` for the redirect from `/` and for the 404 page of an address without a language.

```sh
npm run build
npx wrangler login
npx wrangler deploy
```

The last command makes `dist/` public at once and prints the address. `npx wrangler deploy --dry-run` shows what would be uploaded and needs no account.

The GitHub workflow for pull requests uploads each tested build to Cloudflare as a version with an address of its own. That address is public; the site itself does not change. When a check failed by chance, use "Re-run all jobs": after "Re-run failed jobs", a version that an earlier attempt has already uploaded stays with that attempt, and "Live site" builds and tests everything again after the merge. This workflow and the one that runs after a merge need these two repository secrets; the pull requests also need the variables for [the look at the changed pages](#the-look-at-the-changed-pages):

| Secret | Content |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | the id of the Cloudflare account that holds the Worker |
| `CLOUDFLARE_API_TOKEN` | a Cloudflare account API token with the role `Editor` for this one Worker |

That role can upload a version, put it online, go back to an older one, and connect the Worker to other storage of the account. It cannot create a Worker or change its domain. Everyone who can push a branch to this repository can use the token, also to put a version online before a merge.

GitHub gives no secrets to a pull request from a fork or from Dependabot, so its run stops before the upload. To test it in full, first read the whole change, above all `.github/`, `scripts/`, `package.json`, the lock files, `wrangler.jsonc` and everything that the build and the tests run: from the next step on, its code runs with the token and can spend money on Claude. Then push the commits of a fork to a new branch of this repository and open a pull request from it; on a branch of Dependabot, push a commit of your own.

After a merge, the workflow "Live site" puts the version that passed its tests in the pull request online. If there is none for exactly these files and the newest dataset release, it builds and tests `main` again first. Then it runs the smoke tests on histoire.vda.it.

The same workflow starts when the [dataset](https://github.com/Tsadoq/aosta-valley-toponyms) publishes a stable release, and by hand on `main`: with "Run workflow" on its page under "Actions", or with `gh workflow run live.yml --ref main`.

The dataset's repository starts it with its secret `SITE_ACTIONS_TOKEN`: a fine-grained personal access token for this repository only, with the permission "Actions: Read and write" and no other. Among other things it can start, cancel and delete runs, approve waiting runs of pull requests from forks, and switch workflows off; it cannot push code or read secrets. Everyone who can push a branch to the dataset's repository can use it. When it has expired, the workflow "Update the site" there turns red and the site stays as it is: store a new token under the same name and start that workflow again.

When a dataset release has lost more than 2% of the places that are online, "Live site" ends red at the step "Get the newest dataset" and opens a pull request that lists the missing names. To accept the loss, press "Approve workflows to run" there, wait for the check and merge. To say no, close it; you can still reopen and merge it later. Until it is merged, or a newer stable release has the places again, nothing new goes online, and the checks of other pull requests fail. If the job `ask-about-loss` is red too, no pull request was opened: check that "Allow GitHub Actions to create and approve pull requests" is on in the repository's settings, under "Actions", "General", and start "Live site" again.

When a run of "Live site" is red or cancelled, open it. If the step "Put the version online" did not run, or "Go back to the version before" is green, the site shows the same version as before the run: start the run again if the cause is gone by itself, such as a lost connection, or else merge a correction. If only a step "Post …" at the end is red, the new version is online and passed its tests. In every other case the new version can be online without having passed them: `npx wrangler deployments list --json` shows which versions were online, the newest at the bottom, and `npx wrangler rollback <id>` goes back to one, normally the second `version_id` from the bottom.

## Licence

Required Notice: Copyright Matteo Villosio (https://histoire.vda.it)

The code, texts and design of this site are under the [PolyForm Noncommercial License 1.0.0](LICENSE). Commercial use needs an agreement: write to &#109;&#97;&#105;&#108;&#64;&#104;&#105;&#115;&#116;&#111;&#105;&#114;&#101;&#46;&#118;&#100;&#97;&#46;&#105;&#116;.

The licence does not cover these files, which keep their own:

| Files | Licence |
| --- | --- |
| `public/data/names.json`, `public/data/explanations/`, `public/data/families.json`, `data/tests/accepted-positions.json`, `data/tests/accepted-families.json`: place names, their positions, heights and explanations, and groups of names that come from the same word | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| `public/data/heights.bin`, `tests/component/heights.png`: ground heights | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `pictures/input/`, `pictures/accepted/`, `src/pictures/`: relief, lines, castles, summits and places | ODbL 1.0, CC BY 4.0 and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), file by file in [`pictures/README.md`](pictures/README.md); the legend places have no recorded licence |
| `src/fonts/`, `public/data/geologica.woff2`: Geologica | [SIL Open Font License 1.1](src/fonts/OFL.txt) |

The credits page of the site names the source of each.
