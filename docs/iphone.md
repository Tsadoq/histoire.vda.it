# Trial on a real iPhone

The automated tests run in Playwright's WebKit, which is not Safari on a phone. These trials were done by hand on https://histoire.vda.it.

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
