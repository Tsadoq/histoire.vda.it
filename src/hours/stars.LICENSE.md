# Licence of `stars.json`

`stars.json` is made from the [HYG Database v4.4](https://codeberg.org/astronexus/hyg) by David Nash (astronexus) and is under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), as HYG is. The licence of the site does not cover it.

Data taken: [`hyg_v44.csv.gz` of 2026-07-12](https://codeberg.org/astronexus/hyg/media/commit/53e3df311869e813ace5f1ad2ec4ce909f13256c/data/hyg/CURRENT/hyg_v44.csv.gz).

What was changed, by `data/stars.py`:

- The Sun is left out.
- Kept are the stars with a Hipparcos number. Component stars without one are merged: a group of two or more, none with a number, is one star with their summed light, at the place of the brightest.
- The stars are cut to magnitude 4.6 and declination above -46 degrees.
- Right ascension is turned from hours into degrees. Positions are rounded to 0.1 degree, magnitudes to 0.01.
- All other columns are removed. The file is a flat list: right ascension, declination and magnitude of one star after the other.
