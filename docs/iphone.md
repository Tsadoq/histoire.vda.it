# Trial on a real iPhone

The automated tests run in Playwright's WebKit, which is not Safari on a phone. The trials are done by hand, on https://histoire.vda.it where a section names no other place.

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

## The finished page of the sea of clouds

At `/it/mer-de-nuages/` on the test address of the pull request, which the job `upload` prints in its step “Upload the tested build”.

| Trial | Result |
| --- | --- |
| Move the slider from end to end: the clouds follow the finger without a stutter, and the names and the sentence fit the cloud top | not tried |
| Move the map with one finger, then zoom, turn and tilt it with two: it follows the fingers, and the clouds stay in place | not tried |
| Leave the clouds moving for five minutes: they stay smooth, and the phone gets no more than warm | not tried |
| Once in low power mode: the map still follows the finger and the slider, and looks sharp enough | not tried |
| Pause the clouds and move them again: they stop at once, and go on from where they stopped | not tried |
| Tap a name, then the link in its note: the note shows the height, and the link opens the card of that name | not tried |
| With Safari's bars showing, move the map until a name stands just above the left half of the panel, and tap it; close the note, and do the same with two more names: only the note opens, and no new tab | not tried |
| Set the cloud top high and turn the model: no ground shows through the white wall at its edge | not tried |
| Turn the phone with the page open, and back: the valley is in sight, and after moving the map the button for the whole valley brings it back | not tried |
| Go from the home page to the page: the valley grows evenly, without a stop or a jump | not tried |
| Go back with the arrow at the top left: the same scene of the home page is there | not tried |
| Leave Safari for a minute and return: the map and its clouds are still there, at the same height | not tried |
| Read the page, a note and the text on the sea of clouds in Italian, French and English: no text is cut or lies on another | not tried |
