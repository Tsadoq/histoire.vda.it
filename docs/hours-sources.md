# Sources of "L'ora sulle montagne"

What the page shows, where it comes from and under which licence, and the hours that the dataset gives for the five peaks. Checked on 2026-12-30, with release v1.1.0 of the dataset.

| Abbreviation | Meaning |
| --- | --- |
| CAI | Club Alpino Italiano |
| CC BY, CC BY-SA | Creative Commons Attribution, Attribution-ShareAlike |
| CEF | Centre d'études francoprovençales |
| DBSN, DBTI | Database di Sintesi Nazionale, Database della Toponomastica Italiana |
| DTM | Digital terrain model |
| HYG | Star database made from the Hipparcos, Yale Bright Star and Gliese catalogues |
| IGM, IGN | The national geographic institutes of Italy and France |
| ODbL | Open Database License |
| SCT | Sistema delle Conoscenze Territoriali, the territorial data system of the Aosta Valley region |

## 1. What the page shows

### Terrain

- Source: DTM of the Regione Autonoma Valle d'Aosta (laser flights of 2005 and 2008), [download page](https://geoportale.regione.vda.it/download/dtm/), read through [vda-3d](https://github.com/lennygr/vda-3d) and resampled to 16 m and 32 m.
- Licence: [CC BY 4.0, as the region states it for the DTM](https://metadati.partout.it/metadata_documents/CC_BY_DTM_v2.pdf).
- Taken: the skylines and their horizon heights, the angle of each peak, the height on a peak's card, the ground and the light of the flight, and the valley picture from which the flight starts.
- Credit: "Dati estratti dal Modello Digitale del Terreno (DTM) della Regione Autonoma Valle d’Aosta", CC BY 4.0. Modified: resampled; skylines, angles and lights calculated; relief exaggerated in the valley picture.

### Peaks, places and explanations

- Source: [Aosta Valley Place Names](https://github.com/Tsadoq/aosta-valley-toponyms) (`aosta-valley-toponyms`), release v1.1.0 for this check; the site is built with the newest release.
- Licence: [ODbL 1.0](https://github.com/Tsadoq/aosta-valley-toponyms/blob/v1.1.0/LICENSE); its sources are listed in [`ATTRIBUTION.md`](https://github.com/Tsadoq/aosta-valley-toponyms/blob/v1.1.0/ATTRIBUTION.md) and below.
- Taken: the names of the hour peaks and of the other peaks on the skylines, their positions, the positions of the five places, the facts of the explanations in the notes, and the link to each card in Nomi e origini.
- Credit: "Contains information from [Aosta Valley Place Names](https://github.com/Tsadoq/aosta-valley-toponyms), which is made available here under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/)."

The files `public/data/hours/<place>.json` hold an extract of the dataset, so they are under ODbL 1.0 too. Their angles and horizons come from the terrain (CC BY 4.0).

### Positions

The dataset's sources of positions. At v1.1.0 the peaks and places of this page have positions from SCT and OpenStreetMap only.

| Source | Licence | What this page takes | Credit line |
| --- | --- | --- | --- |
| [Repertorio cartografico SCT, open data of the region](https://geoportale.regione.vda.it/informazioni/open-data/) | [CC BY 4.0, as the region states it for the SCT](https://sct-outil.regione.vda.it/SCTProfessional/static/pdf/CC_BY_Repertorio_SCT_Outil_v3.pdf) | The positions of the five hour peaks, and of other peaks and places | "Dati estratti dal Repertorio cartografico SCT della Regione Autonoma Valle d’Aosta". Modified: matched to names, points chosen. |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) | Positions of peaks and places | "© OpenStreetMap contributors" |
| [IGM, Database di Sintesi Nazionale](https://igmi.esercito.difesa.it/servizi/database-di-sintesi-nazionale) (DBSN) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), stated on the source's page | Nothing now | "Istituto Geografico Militare, Database di Sintesi Nazionale" |
| [IGM, Database della Toponomastica Italiana](https://igmi.esercito.difesa.it/servizi/dbti) (DBTI) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), stated on the source's page | Nothing now | "Istituto Geografico Militare, Database della Toponomastica Italiana". Modified: matched to names, points chosen. |
| [GeoNames](https://www.geonames.org/) | [CC BY 4.0](https://download.geonames.org/export/dump/readme.txt) | Nothing now | "GeoNames". Modified: matched to names, points chosen. |
| [swisstopo, Swiss national map](https://map.geo.admin.ch) | [swisstopo's terms for free geodata](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices): the source must be named | Nothing now | "©swisstopo" |
| [IGN France, BD TOPO](https://www.data.gouv.fr/datasets/bd-topo-r) | [Licence Ouverte 2.0](https://github.com/etalab/licence-ouverte/blob/master/LO.md), with the date of the data | Nothing now | "IGN, BD TOPO®, September 2026" |

A few more positions were read from web pages that the dataset links place by place; the credits page says so.

### Stars

- Source: [HYG Database v4.4](https://codeberg.org/astronexus/hyg) by David Nash (astronexus), [data file of 2026-07-12](https://codeberg.org/astronexus/hyg/media/commit/53e3df311869e813ace5f1ad2ec4ce909f13256c/data/hyg/CURRENT/hyg_v44.csv.gz).
- Licence: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), stated in the [repository](https://codeberg.org/astronexus/hyg). The star file made from it, `src/hours/stars.json`, carries the same licence, apart from the site's own.
- Taken: right ascension, declination and magnitude of the stars.
- Credit: "Star data: HYG Database v4.4 by David Nash (astronexus), CC BY-SA 4.0. Modified: cut to magnitude 4.6 and declination above -46, component stars merged, positions rounded to 0.1 degree, other columns removed. The star file is under CC BY-SA 4.0."

For the typeface and the site's own work (sun, sky, texts and design), see the licences in the [README](https://github.com/Tsadoq/histoire.vda.it/blob/main/README.md#licence).

## 2. The works behind the notes

The notes take facts only (names and hours) and tell them in new words. No text or picture of these works is copied.

### Work: Bétemps and Favre, 2003

- Source: Alexis Bétemps and Saverio Favre, "La montagne et ses noms", [Nouvelles du CEF 47](https://www.centre-etudes-francoprovencales.eu/bollettini/nouvelles-centre-47-2003-697.pdf).
- Licence: none stated in the article; all rights stay with the authors and the publisher ([the PDF](https://www.centre-etudes-francoprovencales.eu/bollettini/nouvelles-centre-47-2003-697.pdf)).
- Taken: the names Pic d'Onze Heures, pic de None, Pointe de Deux Heures and Pointe de Douze Heures.
- Credit: "A. Bétemps, S. Favre, La montagne et ses noms, Nouvelles du Centre d’études francoprovençales 47 (2003)".

### Work: CAI, I nomi delle montagne, 2016

- Source: [proceedings of the CAI sections of Varallo and Milan](https://csc.cai.it/wp-content/uploads/2018/03/Atti_NomidelleMontagne_impaginato_v12_lr.pdf), with the articles of Alexis Bétemps and Ester Cason Angelini.
- Licence: not an open licence; copies of the texts need permission and must be noncommercial and name the source ([notice in the PDF](https://csc.cai.it/wp-content/uploads/2018/03/Atti_NomidelleMontagne_impaginato_v12_lr.pdf)).
- Taken: facts on the hour names of the Becca di Nona, the Grivola and the Barbeston.
- Credit: "CAI, I nomi delle montagne prima di cartografi e alpinisti (2016)".

### Work: Henry Suter

- Source: [Noms de lieux de Suisse romande, Savoie et environs](http://www.henrysuter.ch/glossaires/topoN0.html), and its page [topoE1](http://www.henrysuter.ch/glossaires/topoE1.html).
- Licence: not an open licence; "Reproduction partielle autorisée avec l'accord de l'auteur et mention de la source" ([notice in the page](http://www.henrysuter.ch/glossaires/topoN0.html)).
- Taken: the hours of the Mont de Nona and the Becca de Nona, and the former names of the Becca de Nona and Mont Emilius.
- Credit: "Henry Suter, Noms de lieux de Suisse romande, Savoie et environs".

### Work: Wikipedia

- Source: Italian Wikipedia, [Becca di Nona](https://it.wikipedia.org/wiki/Becca_di_Nona), [Monte Emilius](https://it.wikipedia.org/wiki/Monte_Emilius), [Grivola](https://it.wikipedia.org/wiki/Grivola) and [Georges Carrel](https://it.wikipedia.org/wiki/Georges_Carrel).
- Licence: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
- Taken: the names Bec de onze heures and Bec de dix heures, and the hour at which the sun is seen over the Becca di Nona.
- Credit: "Wikipedia".

### Work: Gian Mario Navillod

- Source: [Monte Emilius](https://gian.mario.navillod.it/monte-emilius/).
- Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), stated on the page.
- Taken: the former name "Pic des 10 heures".
- Credit: "Gian Mario Navillod, Monte Emilius".

### Work: Abbé Henry, 1929

- Source: Joseph-Marie Henry, Histoire populaire, religieuse et civile de la Vallée d'Aoste, through the dataset ([its attribution](https://github.com/Tsadoq/aosta-valley-toponyms/blob/v1.1.0/ATTRIBUTION.md)).
- Licence: public domain; the author [died in 1947](https://www.treccani.it/enciclopedia/joseph-marie-henry_(Dizionario-Biografico)).
- Taken: the former name Pic de dix heures.
- Credit: "Joseph-Marie Henry, Histoire populaire, religieuse et civile de la Vallée d’Aoste, 1929".

## 3. The hours of the five peaks

Every explanation of the dataset for the five peaks. A row has one source; an explanation that names two sources has a row for each. "none" means that the explanation gives no hour. Former names count as the hour they name.

### Hour of the page

The page gives the hour that most distinct sources give. The exception is the Becca di Nona: 11, from its old name "Pic de Onze Heures".

| Peak | Seen from | On the page | Distinct sources for each hour |
| --- | --- | --- | --- |
| Mont Emilius | Aosta | 10 | 10: 4 (Suter, Wikipedia, Henry, Navillod); 11: 1 (Bétemps) |
| Becca di Nona | Aosta | 11 | 11: 2 (Suter, Wikipedia); 12: 2 (Bétemps, Henry); 15: 2 (Suter, Cason Angelini) |
| Barbeston | Châtillon | 12 | 12: 3 (Bétemps, Vescoz, Henry) |
| Barbeston | Saint-Vincent | 14 | 14: 3 (Bétemps, Vescoz, Henry) |
| Grivola | Saint-Pierre | 12 | 12: 1 (Henry) |
| Mont de Nona | Pallusieux | 15 | 15: 1 (Suter) |

The counts follow the sources that the dataset cites, not a reading of the works.

### Mont Emilius (vda-01160)

| Id | Source | Hour | Says |
| --- | --- | --- | --- |
| D1310 | Bétemps e Favre 2003 | 11 | pic d'Onze Heures |
| D1311 | Suter | 10 | Pic des Dix Heures |
| D1370 | Bétemps e Favre 2003 | 11 | pic d'Onze Heures |
| D1371 | Wikipedia (cita: CAI Valle d'Aosta 2011) | 10 | Bec de dix heures |
| D1539 | Bétemps e Favre 2003 | 11 | pic d'Onze Heures |
| H0282 | Abbé Henry | 10 | Pic de dix heures |
| H0285 | Abbé Henry | 10 | Pic de dix heures |
| H0304 | Abbé Henry | none | Mont Pie, 1871 |
| G0122 | Bétemps & Favre 2003 | 11 | pic d'Onze Heures |
| G0122 | Navillod | 10 | pic de dix heures |

### Becca di Nona (vda-00156)

| Id | Source | Hour | Says |
| --- | --- | --- | --- |
| D0182 | CAI, Atti (cita: Bétemps) | 12 | nona, here midday |
| D0200 | Suter | 11, 15 | Pic de Onze Heures; nona, about 15 |
| D0209 | CAI, Atti (cita: Cason Angelini) | 15 | the sun culminates at three |
| D0210 | Wikipedia | 11 | the sun seen from Aosta at eleven; Bec de onze heures |
| D0211 | CAI, Atti (cita: Bétemps) | 12 | nona, midday |
| D0211 | CAI, Atti (cita: Henry 1941) | 12 | nona, midday |
| H0283 | Abbé Henry | none | named Pic Carré in 1857 |
| H0292 | Abbé Henry | none | christened Pic Carrel in 1878 |
| G0082 | Bétemps & Favre 2003 | 12 | an hour after the pic d'Onze Heures |
| G0082 | Wikipedia | none | only the date of the renaming |

### Barbeston (vda-00124)

| Id | Source | Hour | Says |
| --- | --- | --- | --- |
| D0146 | Bétemps e Favre 2003 (cita: Perron) | 12 from Châtillon, 14 from Saint-Vincent | Pointe de Douze Heures, Pointe de Deux Heures |
| D0147 | CAI, Atti (cita: Bétemps) | 12 from Châtillon, 14 from Saint-Vincent | the same two names |
| D0148 | CAI, Atti (cita: Bétemps) | 12 from Châtillon, 14 from Saint-Vincent | the same two names |
| D1617 | CAI, Atti (cita: Vescoz 1870) | 12 from Châtillon, 14 from Saint-Vincent | hour name, two o'clock |
| D1617 | CAI, Atti (cita: Henry 1941) | 12 from Châtillon, 14 from Saint-Vincent | hour name, two o'clock |
| D1618 | CAI, Atti (cita: Vescoz 1870) | 12 from Châtillon, 14 from Saint-Vincent | hour name, midday |
| D1618 | CAI, Atti (cita: Henry 1941) | 12 from Châtillon, 14 from Saint-Vincent | hour name, midday |
| G0078 | Bétemps & Favre 2003 | 12 from Châtillon, 14 from Saint-Vincent | the same two names |

### Grivola (vda-00174)

| Id | Source | Hour | Says |
| --- | --- | --- | --- |
| D0201 | CAI, Atti (cita: Henry 1941) | 12 | Becca de None at Saint-Pierre, midday |
| D1027 | CAI, Atti (cita: Perrin 2003) | none | white with grey streaks; Becca de None "because of its position", no hour |
| D1027 | CAI, Atti (cita: Giacosa 1925) | none | formerly Pic-de-Nomenon |
| D1028 | Wikipedia (cita: Giacosa; Henry; Rousset) | none | thrush, girl or scree |
| H0294 | Abbé Henry | none | girl, virgin |
| G0111 | Wikipedia (Giacosa; Henry; Rousset) | none | thrush, girl or scree |

### Mont de Nona (vda-01152)

| Id | Source | Hour | Says |
| --- | --- | --- | --- |
| D1302 | Suter | 15 | nona, about 15, for Pallusieux |
