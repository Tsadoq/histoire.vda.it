# Sources of "Mare di nubi"

What the page shows, where it comes from and under which licence, and the source of each statement in its text on how a sea of clouds forms. The sources of that text were opened on 2026-12-31.

| Abbreviation | Meaning |
| --- | --- |
| ARPA | Agenzia Regionale per la Protezione Ambientale, the regional environment agency |
| CC BY | Creative Commons Attribution |
| DTM | Digital terrain model |
| ODbL | Open Database License |
| SMI | Società Meteorologica Italiana |
| WMO | World Meteorological Organization |

## 1. What the page shows

### Terrain

- Source: DTM of the Regione Autonoma Valle d'Aosta, [download page](https://geoportale.regione.vda.it/download/dtm/), read through [vda-3d](https://github.com/lennygr/vda-3d) and resampled to 32 m.
- Licence: [CC BY 4.0, as the region states it for the DTM](https://metadati.partout.it/metadata_documents/CC_BY_DTM_v2.pdf).
- Taken: the ground of the 3D map, the height of each place (the highest ground around its position) and the share of the land above each cloud top.
- Credit: "Dati estratti dal Modello Digitale del Terreno (DTM) della Regione Autonoma Valle d’Aosta", CC BY 4.0. Modified: resampled; relief exaggerated; ground raised or lowered at the places to match their heights; shares of land calculated.

### Peaks, towns and villages

- Source: [Aosta Valley Place Names](https://github.com/Tsadoq/aosta-valley-toponyms) (`aosta-valley-toponyms`); the site is built with the newest release.
- Licence: [ODbL 1.0](https://github.com/Tsadoq/aosta-valley-toponyms/blob/main/LICENSE); its sources are listed in [`ATTRIBUTION.md`](https://github.com/Tsadoq/aosta-valley-toponyms/blob/main/ATTRIBUTION.md) and on the credits page of the site.
- Taken: the names and positions of the peaks, towns and villages inside the region, and the link to each card in Nomi e origini.
- Credit: "Contains information from [Aosta Valley Place Names](https://github.com/Tsadoq/aosta-valley-toponyms), which is made available here under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/)."

`public/data/above.json` (the places and the shares of land) and `public/data/raised-heights.bin` (the ground, raised or lowered at the places) are made from both, so they are under ODbL 1.0; the heights and the shares of land come from the terrain (CC BY 4.0).

The clouds are not weather data: they end at the height that the visitor sets.

## 2. How a sea of clouds forms

The text behind the button takes facts only and tells them in new words. No text or picture of these works is copied.

| Statement | Source |
| --- | --- |
| A sea of clouds is a layer of low clouds, stratus, that can form in the valleys, most often under high pressure in winter. | [Météo-France](#work-météo-france) |
| Cold air is denser and heavier than warm air, flows down and gathers in valley floors. | [Nimbus](#work-nimbus) |
| In a temperature inversion it is cold below and warm above, the reverse of the usual. | [ARPA Piemonte](#work-arpa-piemonte) |
| The inversion works like the lid of a pot and keeps the air below from rising. | [MeteoSwiss](#work-meteoswiss) |
| Under the inversion the cool, damp air stays, and shows as low stratus or fog. | [MeteoSwiss](#work-meteoswiss) |
| The winter sun is often too weak to clear these clouds, so they can last several days. | [Météo-France](#work-météo-france) |
| The upper surface of real stratus generally shows undulations; on the page it is flat. | [WMO](#work-wmo) |

### Work: Météo-France

- Source: [La mer de nuages](https://meteofrance.com/meteo-a-z/la-mer-de-nuages).
- Licence: not an open licence; the content may be used for information or education, unaltered and with the source named ([conditions](https://meteofrance.com/droits-de-reproduction)).
- Taken: what a sea of clouds is, when it forms, and why it can last.
- Credit: "Source : Météo-France".

### Work: Nimbus

- Source: Daniele Cat Berro, [Che cosa è l'inversione termica](https://www.nimbus.it/faq/011224inversione.htm), SMI and Nimbus, 2001.
- Licence: not an open licence; all rights reserved ([notice](https://www.nimbus.it/menubaralta/copyrights.htm)).
- Taken: that cold air is heavier and gathers in valley floors.
- Credit: "Daniele Cat Berro, SMI/Nimbus".

### Work: ARPA Piemonte

- Source: [Inversione termica](https://www.arpa.piemonte.it/voce-glossario/inversione-termica).
- Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([notice](https://www.arpa.piemonte.it/note-legali)).
- Taken: what a temperature inversion is.
- Credit: "Arpa Piemonte".

### Work: MeteoSwiss

- Source: [Inversion](https://www.meteoswiss.admin.ch/weather/weather-and-climate-from-a-to-z/inversion.html), and the blog article [Mehrfach-Inversionen](https://www.meteoschweiz.admin.ch/ueber-uns/meteoschweiz-blog/de/2022/11/mehrfach-inversionen.html) of 2022.
- Licence: not an open licence; information may be reproduced with the source named ([legal information](https://www.meteoswiss.admin.ch/about-us/legal-information.html)).
- Taken: the comparison with the lid of a pot, and that damp air stays under the inversion.
- Credit: "Source: MeteoSwiss".

### Work: WMO

- Source: International Cloud Atlas, [stratus seen from aircraft](https://cloudatlas.wmo.int/en/observation-of-clouds-from-aircraft-descriptions-stratus.html).
- Licence: not an open licence; copying is allowed only for personal, non-commercial use, and other uses need permission ([copyright](https://cloudatlas.wmo.int/en/copyright.html)).
- Taken: that the upper surface of stratus generally shows undulations.
- Credit: "World Meteorological Organization, International Cloud Atlas".

For the typeface and the site's own work (texts and design), see the licences in the [README](https://github.com/Tsadoq/histoire.vda.it/blob/main/README.md#licence).
