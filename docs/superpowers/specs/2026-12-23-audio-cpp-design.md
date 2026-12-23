# audio.cpp and the audio clients

Status: approach and points approved by the user on 2026-12-23.

## Intent

aiCast asks an audio server for each song. The person running the radio wants to use [audio.cpp](https://github.com/0xShug0/audio.cpp), which runs several music models behind one server, starting with ACE Music V1 Flash and ACE-Step. aiCast uses what the server declares, whatever models it has.

## Goals

1. Use audio.cpp as an audio server, next to ACE-Step and acestep.cpp.
2. Send each model the parameters it declares, within the limits it declares.
3. Choose the model from the list of the server.
4. Receive MP3 from the server, and say clearly when the server cannot make it.
5. Tell in the log and in the panel why the last song failed.
6. Go on with the next theme when the server refuses a song, and turn the theme off when an option asks for it.
7. Follow the documented task API of ACE-Step.

## Scope

Configuration, API, audio clients, generator, the Audio box of the Endpoints tab and the README. Text services have their own design, and the wider interface work has another.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A** | Ask the server which options the model accepts and send those | Covers other models that write songs; depends on what the server declares |
| B | Two fixed profiles, Flash and ACE-Step | Simple and predictable; each model or renamed option needs a code change |

**Chosen by the user: A.**

## Configuration

```json
"audio": {
	"url": "http://localhost:8080",
	"apiKey": "",
	"api": "audio.cpp",
	"model": "ace-music-flash"
}
```

- `audio.api`: `acestep`, `acestep.cpp` or `audio.cpp`.
- `audio.model`: id of the model on the audio.cpp server. A string, kept while another API is chosen; with `audio.cpp` it must be a non-empty string.
- `generation.inferenceSteps`: optional. Absent means the default of the model or server. The default configuration leaves it out.

## audio.cpp client

For each song:

1. `GET /v1/models?include_params=true`, and find the entry whose `id` is `audio.model`. Reading it for each song keeps up with changes on the server.
2. Build `options` from the entry's `params`. Each of these is sent when the model declares an option with that name, numbers limited to its `min` and `max`:

| Option | Value |
|---|---|
| `lyrics` | the lyrics; `[Instrumental]` for an instrumental |
| `language` | the language of the band, for a song with lyrics |
| `duration_sec` | the duration of the theme or the default one |
| `num_inference_steps` | `generation.inferenceSteps`, when set |
| `seed` | the seed of the song |

3. `POST /v1/audio/speech` with `model`, `input` (style and title), `response_format: "mp3"` and `options`.
4. Check the reply. Audio that starts as a WAV file means a server built without the MP3 module: the failure reads `audio.cpp answered with WAV: build its server with the mp3_encode module`.

The request stays open until the song is ready, up to 30 minutes. It uses `node:http` or `node:https`, whose requests wait as long as the caller allows.

An error reply is `{ "error": { "message", "type" } }`. The failure carries the HTTP status and the message, cleaned for one log line, with the API key replaced by `***`.

## Models offered

A model can sing the songs of aiCast when its entry is in `offline` mode, declares `lyrics` and `duration_sec`, and requires nothing besides `lyrics`. `POST /api/audio/models` lists those, sorted by id.

## ACE-Step clients

- `acestep`: `POST /release_task`, then `POST /query_result` with `task_id_list`, every 2 seconds for up to 10 minutes. The entry of the task in `data` has `status` 0 in progress, 1 done, 2 failed; its `result` is a JSON text with a list whose first `file` is the path to download.
- `acestep.cpp`: `POST /synth`, then `GET /job`.
- Both share the request headers, the polling loop and the download.

## Instrumentals

The lyrics of an instrumental are `[Instrumental]` for every server and model. The generator writes it in the audio request, so the clients send the lyrics they receive. Title, `.txt` file and tags of the song have no lyrics.

## Failures

- A rejection is HTTP 400 or 422 in reply to the request that hands over the song: the server says that the same request can never succeed. The generator deletes the `.txt` of the song and goes on at once with the next enabled theme.
- `generation.disableRejectedThemes` (`false` by default) decides what happens to the theme:
  - `false`: the theme stays on and is passed over until the next song starts, that is until the playback cursor changes; then it has its turn again, with a new song. Its songs already queued wait with it, with their text saved, so a round asks for one song per theme. The log has `song "<title>" rejected, on to the next theme: <reason>`. `audioError` holds the reason until a song succeeds. When every enabled theme has been passed over, the generator pauses for 30 seconds, as after any failure, and begins again with all of them.
  - `true`: the theme is turned off (`enabled: false`, saved, as its switch does). The log has `theme off after "<title>": <reason>`. With every theme off, nothing is generated. A theme is in use again once it is turned on and saved.
- Everything else is retried with the saved text after a pause of 30 seconds: connection problems, 401, 403, 404, 429, 5xx, a WAV reply, a missing model, a task that ends as failed.
- `GET /api/status` has `audioError`: the reason of the last failed audio request, present until a song is made, a rejection turns its theme off, or the audio settings are saved.
- `GET /api/status` has `themeErrors`: `{ band, themeKey, reason }` for each theme the daemon turned off, emptied when the themes are saved; an entry goes away with its theme.

## API

- `POST /api/audio/models` with `{ url, apiKey }`: `{ models: [ { id } ] }`. An omitted key is the saved one, for its own origin. Errors: 400 `Invalid audio endpoint URL`, 502 `Model discovery failed`, 504 `Model discovery timed out`.
- `PUT /api/settings`: `audio.model` as above; `""` in `generation.inferenceSteps` unsets it; `generation.disableRejectedThemes` is a boolean.
- `GET /api/status`: `audioError`, `themeErrors`.

## Panel

```
Audio URL: [http://localhost:8080]   API Key: [        ]
API: [audio.cpp v]   Model: [ace-music-flash v]   [Refresh]
Last audio error: audio.cpp answered with WAV: build its server with the mp3_encode module
```

- *Model* and *Refresh* show with `audio.cpp`. The list loads when the panel opens, when API, address or key change, and on Refresh. A saved model outside the list stays visible and chosen.
- *Inference steps* may be empty; its placeholder reads `Model default`.

## Documentation

The README covers the three audio servers, the build of audio.cpp with `mp3_encode`, a server configuration with both models and `cancel_on_disconnect`. Options that belong to one model are in that configuration: the ACE-Step entry has `"default_request_options": { "use_cot_caption": false }`, which keeps the style as written.

## Checks

- requests and replies of each client against a local HTTP server that speaks its documented API;
- option selection and limits for a model that declares all, some or none of the options;
- WAV reply, error reply, busy server, missing model, long wait;
- after a rejection the next theme goes on, and the refused one has its turn again after the next song starts; with every theme refused, one pause per round; with the option, the theme is turned off, and with every theme off there are no more requests; a failed task is retried with the same text;
- the panel in a browser at 1280 and 390 px.
