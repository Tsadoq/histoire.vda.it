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
