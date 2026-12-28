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
