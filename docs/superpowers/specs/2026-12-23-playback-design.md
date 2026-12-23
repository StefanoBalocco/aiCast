# Playback order and wake-ups

## Intent

Each theme plays its songs strictly by number, and the two loops of the daemon (playback and generation) wait for a signal whenever they have nothing to do.

## Song choice

- The themes take turns in the order of the configuration, starting from the one after the playback cursor.
- The song of a theme is number `last played + 1`. A theme whose file is missing is skipped for that turn, whatever later numbers it has.
- The "next" override follows the same rule: it is consumed when its song is there, and stays set otherwise while the scan goes on. A newer override posted while its song is read wins.
- With no song to play the provider kicks the generator.

## Signals

The broadcaster and the generator each hold one promise. The loop renews it before it checks and awaits it when there is nothing to do; `kick()` resolves it, so a change made during the check ends the wait at once.

| Loop | Kicked by |
|---|---|
| Broadcaster | a saved song, a request to `/api/*` other than GET, a listener leaving |
| Generator | a song start, the end of an audio job, a change of the listeners, a provider with no song, a request to `/api/*` other than GET |

A loop ends when the last listener leaves, and a new listener starts it again. The only timers are the pacing of the audio frames, the 30 second pause after a failure and the polling inside the audio clients.

## Pacing

One clock serves the whole transmission: the moment the sound sent so far ends. Each frame moves it on by its duration, and the broadcaster pauses whenever it is more than 2 seconds away. The songs follow each other on it, so the sending, and the song the panel shows, stay 2 seconds ahead of the sound. After a silence the clock starts again from the present. A new listener first receives the frames whose sound has not ended, so it has the same 2 seconds in store as the others.

## Next song to generate

1. One snapshot: configuration, open themes from the cursor, planned songs, counter of each open theme. A theme passed over after a rejection is closed until the next song starts, and its queued songs wait with it; when all are closed, all open.
2. Position `p`, for `p` below `generation.lookahead`, is theme `p % count`, number `last played + 1 + floor( p / count )`.
3. The first position neither planned nor saved as MP3 is generated. Its saved `.txt` is used when there is one.

At a song start the counter, the cursor and the total change in the same tick.

## Checks

- Provider: a theme with a missing number, all themes missing, the override.
- Broadcaster: waits without asking again, kick while waiting and while asking, last and new listener, the 2 seconds after many songs, the clock after a silence, the frames given to a new listener and to one that comes back.
- Generator: gap, saved text, quiet with the songs ready, each wake-up, end of the loop, songs reported.
- Routes: which requests kick.
