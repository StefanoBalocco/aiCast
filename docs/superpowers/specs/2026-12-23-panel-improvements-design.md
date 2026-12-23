# Panel improvements

Status: the five parts were chosen by the user on 2026-12-23.

## Intent

The person running the radio sees problems, listens to the stream and keeps unsaved work from any tab of the panel.

## Problems in the status rail

A row of the console rail, under the status strip and above the tabs, present only while there is something to report:

- `Audio: <reason>` while `/api/status` has `audioError`;
- `<name of the service> is off: <reason>` for each entry of `textErrors`;
- `No text service in use` when `textService` is absent and `textErrors` is empty;
- one entry for all of `themeErrors`: `Theme 2 is off: <reason>`, or `Themes 2, 5 are off: <latest reason>`, with the numbers of their rows.

Each problem is a button that opens its tab: Themes for a theme, Endpoints for the others. It takes one line, cut with an ellipsis, with the whole text as its title. A failed poll reports nothing. The row is a polite live region, and its text changes only when a problem changes.

## Listening from the panel

A button in the status strip, before the stream address: `Listen`, then `Stop` while the stream is open. It plays the stream address the panel shows, in the browser. The audio object lives in the script, outside the template. Every start opens a new connection, so the sound is the live one; Stop closes the connection. The panel counts as a listener while it plays, and songs are generated while there is a listener. When the stream cannot be played or ends, the button returns to `Listen`, and a failure shows `Cannot play the stream` in the place of the copy feedback.

## Unsaved changes

- A tab has unsaved changes when what its Save would send differs from what it would have sent right after the last load. Undoing an edit by hand clears the mark.
- The tab shows a dot after its label, and its accessible name adds `, unsaved changes`.
- Closing or reloading the page while any tab has unsaved changes asks for confirmation through the browser (`beforeunload`).
- Saving a tab keeps the unsaved changes of the others.
- A service or a theme turned off by the daemon is not an unsaved change.

## Questions beside the button

- Removing a band, resetting the play counter of a theme, resetting all play counters and resetting the songs played counter ask beside the pressed button, with `Remove` or `Reset` and `Cancel`.
- The question is one popover, anchored to the button; a browser without CSS anchor positioning shows it centred.
- Focus starts on `Cancel` and returns to the button. Escape and a click elsewhere close the question.

## Rows of themes and bands

- A theme in `themeErrors` has its switch off and the note `Disabled after an error: <reason>` on its row, with the rules of the text services: turned off once per error, a theme turned on again in the panel stays on through later polls with the same error.
- `↑` and `↓` buttons move a row; their accessible names are `Move theme up`, `Move theme down`, `Move band up`, `Move band down`, also their titles.
- The duration of a theme has the visible label `Duration (s)`.
- *Add entry* of the themes is disabled while no band is saved, with the text `Add and save a band first.` beside it.

## Generation tab

- The checkbox `Turn off a theme when the audio server rejects its song` holds `generation.disableRejectedThemes`. It is saved with the tab and counts among its unsaved changes.

## Layout

- The `Copy` text stays inside its button.
- Song and band on air have more room than the stream address.
- In the Audio box the address and the key take the same width as those of a text service.
- Buttons beside a field have its height and share its baseline.
- Placeholders are readable in full at 390 px.
- No horizontal overflow at 390, 720 and 1280 px.
