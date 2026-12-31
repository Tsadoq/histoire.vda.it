# Pictures of the valley

`uv run python pictures/draw.py` draws these files in `src/pictures/` again from the files in `input/`:

- `<scene>-<width>.avif` and `.webp`: the model of the valley in eight kinds of light, 1000 and 1700 pixels wide.
- `relief` and `river`: the greys that the 3D map lays over its ground.
- `lines.json`: the lines and points that lie on the valley pictures. They are SVG paths and `[x, y]` positions in a view box of `0 0 1000 604.7`, so they fit both widths. Each of the `summits` is `{at, height}`, with the height in metres, and each of the `sightlines` is `[x, y, x, y]`.

`uv run python pictures/sightlines.py` calculates `input/sightlines.json` again from `input/castles.geojson` and `input/heights-32m.png`. Run it before `draw.py` whenever a castle moves: a few metres can open or close a line.

`uv run python pictures/skyline.py` draws these files in `src/pictures/hours/` from `input/heights-16m.png`, one pair for each of the five places of the hours page:

- `<place>.webp`: the mountains as one sees them from the place, from bearing 35° to 325° at 24 pixels a degree, with a transparent sky.
- `<place>.json`: `top`, the angle of the upper edge of the picture in degrees, the lower one being -7°; and `horizon`, the angle of the skyline at every tenth of a degree of those bearings, 2,901 whole numbers in hundredths of a degree.

These commands, in this order, make the files of the flight in `src/flight/` again, in less than a minute and with about 2 GB of memory. They need a C compiler, and pass files to each other in `work/`, which is not in git.

```sh
uv run python pictures/tin.py 0.03 0.3 70 130
uv run python pictures/encode.py
node pictures/finish.ts
node pictures/tex.ts
```

`tin.py` chooses the points of the ground from `input/heights-16m.png`; its arguments say how far the ground may miss the terrain. The outline of the region and the light come from the model of the valley, drawn from `input/heights-32m.png`.

- `ground.bin`, packed with gzip: the number of points, their columns, rows and metres, and one bit for each triangle between them that says whether it lies inside the region. The page builds the triangles from the points.
- `light.avif`: the light of the evening on the ground, seen from above, in grey.
- `meta.json`: where the eye stands, and how the picture of the valley on the home page lies over the ground.

`npm run still` takes the still pictures of the 3D maps in `src/pictures/`, `map-*` for Nomi e origini and `clouds-map-*` for Mare di nubi, and writes `clouds-map.css`, which says where the page lays the latter. These have as much room around the valley as `clouds-high-1700.avif`, so take them again when `draw.py` changes that file. The `README.md` of the repository says when else.

`accepted/` holds the pictures and horizons that the tests compare with.

## Sources and licences

| File | Content | Source and licence |
| --- | --- | --- |
| `input/heights-16m.png` | Ground heights every 16 m in decimetres, EPSG:23032: 5,522 cells from west to east and 3,570 from north to south, the first at 329117 E, 5093888 N, the upper left corner of the map; 0 lies outside the region. `heights-32m.png` holds every second cell of it | Digital terrain model of the Regione Autonoma Valle d'Aosta, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), read through [vda-3d](https://github.com/lennygr/vda-3d) and resampled |
| `input/heights-32m.png` | Ground heights every 32 m in decimetres, EPSG:23032; 0 lies outside the region | Digital terrain model of the Regione Autonoma Valle d'Aosta, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), read through [vda-3d](https://github.com/lennygr/vda-3d) and resampled |
| `input/relief.jpg` | The relief seen from above | Drawn from the same terrain model, CC BY 4.0 |
| `input/river.json` | Course of the Dora Baltea, in map units | Calculated from the same terrain model, CC BY 4.0 |
| `input/valleys.geojson` | 14 side valleys as catchment areas | Calculated from the same terrain model, CC BY 4.0 |
| `input/road.geojson` | Indicative course of the Roman road, not the archaeological one, in two stretches: Pont-Saint-Martin to Aosta and Aosta to Gran San Bernardo. The branch to the Piccolo San Bernardo is not in the file | Calculated as the easiest way over the same terrain model, CC BY 4.0 |
| `input/sightlines.json` | Pairs of castles that see each other | Calculated by `sightlines.py`, with towers of 12 m and the earth's curve, from the same terrain model, CC BY 4.0, and the positions in `input/castles.geojson`, ODbL 1.0 |
| `input/names.json` | 2,020 place names with their position in map units | [Aosta Valley Place Names](https://github.com/Tsadoq/aosta-valley-toponyms), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), reduced to name and position; it includes data of © OpenStreetMap contributors and the other sources in its `ATTRIBUTION.md` |
| `input/summits.geojson` | Four summits above 4,000 m, and Becca di Nona | The four: Wikipedia, [List of Alpine four-thousanders](https://en.wikipedia.org/wiki/List_of_Alpine_four-thousanders), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Becca di Nona: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL 1.0 |
| `input/castles.geojson` | 18 castles, each with its object in OpenStreetMap, such as `way/180736202`; Passerin d’Entrèves is the Castello di Châtillon there | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL 1.0 |
| `input/legends.geojson` | 20 places of legends, each placed on its municipality, not on the exact spot | *Nouvelles du Centre d'études francoprovençales* no. 45, 2002; Italia.it for the Ponte del diavolo. No licence recorded; only titles and positions are kept |
| Pictures in `src/pictures/` but `clouds-map-*`, and `accepted/*.webp` | The finished pictures, and the eight valley pictures as they were accepted | Drawn from the same terrain model, CC BY 4.0 |
| `src/pictures/clouds-map-*` | The still pictures of the map of Mare di nubi | Taken from the ground in `public/data/raised-heights.bin`, ODbL 1.0; its heights come from the same terrain model, CC BY 4.0 |
| `src/pictures/hours/<place>.json`, and `accepted/<place>.json` | The horizons of the five skylines, as drawn and as they were accepted | Calculated from the same terrain model, CC BY 4.0 |
| `src/flight/ground.bin`, `light.avif` and `meta.json` | The ground of the flight, the evening light on it and where the eye stands | Calculated from the same terrain model, CC BY 4.0 |
| `src/pictures/lines.json` | The finished lines and points | Drawn from the files above, each part under the licence of its file: place names and towns ODbL 1.0; summits CC BY-SA 4.0 and ODbL 1.0; castles ODbL 1.0; sightlines ODbL 1.0 and CC BY 4.0; legends without a recorded licence; river, valleys and road CC BY 4.0 |
| `tests/component/heights.png` | Reference heights for the test of the map's ground, in metres as red × 256 + green; 0 lies outside the region | Calculated from the same terrain model, CC BY 4.0 |

A map unit is 88.352 m. The map is 1,000 units wide and starts at its upper left corner.
