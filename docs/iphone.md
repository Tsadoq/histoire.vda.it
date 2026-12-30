# Trial on a real iPhone

The automated tests run in Playwright's WebKit, which is not Safari on a phone. These trials were done by hand, on https://histoire.vda.it where a section names no other place.

iPhone 17, latest iOS version, Safari, 2026-12-29.

| Trial | Result |
| --- | --- |
| Scroll the whole home page, slowly and fast: every scene has its valley and its words | ok |
| Open the names map and go back, three times | ok |
| No jump when the still picture turns into the live map | ok |
| Pinch, also with a thumb resting on the screen | ok |
| Tilt with two fingers | ok |
| Move the map with one finger | ok |
| Leave Safari for a minute and return: the map is still there | ok |
| Open the map ten times without a crash | ok |
| Search with the keyboard open: the results are in sight | ok |
| Open a name, then "Profilo", and move the slider | ok |
| Open the list over an open card: the card behind it is blurred | ok |
| VoiceOver, on the iPhone and on the Mac | not tried |

## The flight from the home page

Tried on a test build, before the flight was part of the site.

iPhone 17 Pro Max, latest iOS version, Safari, 2026-12-30.

| Trial | Result |
| --- | --- |
| Start the flight five times: no stutter, no jump at the start or at the landing, the ground sharp enough, no mountain too high at first, no cut edges, no empty floor | ok |
| Tap while the valley grows and during the flight: the finished page is there at once | ok |
| Go back: the same scene of the home page is there | ok |
| Leave Safari for a minute and return | ok |

## The finished page of the hours

Tried on a test build, before the page was part of the site.

iPhone 17 Pro Max, latest iOS version, Safari, 2026-12-30.

| Trial | Result |
| --- | --- |
| Start the flight from the home page: no stutter, no jump at the start or at the landing, then the finished page | ok |
| Start the flight and tap at once, before the view flies down; go back, start it again and tap during the flight: each time the finished page is there at once | ok |
| Choose each of the five places: its mountains and the names of its peaks show | ok |
| Move the slider: the sun follows its path, and the two times follow the finger | ok |
| Play the day: the sun stops at each peak named after an hour, the note opens and closes, and the day goes on | ok |
| Tap a peak named after an hour: the sun moves over it, and the note leads to the card of the name | ok |
| Zoom in on the mountains with two fingers: they turn at most a little before the zoom starts | ok |
| Close a note with VoiceOver: it goes on at the button of the peak or at the one that plays the day, not at the top of the page | ok |
| After dark, “today”: the sky has its stars, and the button leads to the sun over the peak | ok |
| Read the page in Italian, French and English: no text is cut or lies on another | ok |
| Scroll the home page until Safari's bars are small, then start the flight: no jump when the bars come back | ok |
| One flight in low power mode: the ground is still sharp enough at the landing | ok |
| Choose a day with the date wheel: the day shows | ok |
| Turn the phone during the flight: the finished page is there at once | ok |
| In Safari on the Mac, type a day and leave the field: the day shows | ok |
