# Text services and thinking level

Status: approved on 2026-12-22, service types and logs revised by the user on 2026-12-23.

## Intent

aiCast asks a text model for band names, style descriptions, titles and lyrics. The person running the radio wants to keep several LLM services at hand, pick the one in use from the panel, use an OpenCode Go subscription as one of them, and choose how much the model thinks, from the levels the chosen model really offers.

## Goals

1. Save any number of text services; one is chosen, and one is in use.
2. Enter address and key once per service, then choose service, model and thinking level in one row.
3. Support OpenAI compatible and Anthropic compatible services through one general path, OpenCode Go included.
4. Offer the thinking levels declared by the server for the selected model, and deliver the chosen level in the format that server expects.
5. Turn off a service that fails, and let the person turn it on again.
6. Validate the whole configuration in one place.
7. Name the model in the logs, so that they tell which model wrote what and which one has problems.

## Scope

This change covers the text side: configuration, API, LLM client, Endpoints tab, README. The audio endpoint, audio.cpp and the wider interface work are separate designs. The person chooses a service, and the choice stays until the person chooses another; the daemon uses the chosen service or, while it cannot, the next usable one. The thinking level is a named level; token budgets belong to a later design.

Everything here, this document included, goes into one commit.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| A | A list of complete endpoints (address, key, model, parameters), one active | One click switches everything; two models of one service need the key twice |
| B | A single endpoint plus saved profiles copied into it | Simple server side; keys live in two places and copies drift |
| **C** | Services (address and key) apart from the choice of service, model and level | Key entered once, quick model changes; two concepts in the panel |

**Chosen by the user: C.** Its weak point is choosing model and level again after switching service. Each service therefore remembers its last model and level (author's call).

## Configuration

```json
"text": {
	"active": "5f0c0b6e9d3a4f1c8a7e2b1d0c9f8e7a",
	"services": [
		{
			"id": "5f0c0b6e9d3a4f1c8a7e2b1d0c9f8e7a",
			"enabled": true,
			"name": "Home server",
			"type": "openai",
			"url": "http://localhost:8080/api/v1",
			"apiKey": "",
			"model": "qwen3-8b",
			"reasoningEffort": "high",
			"temperature": 0.75
		}
	]
}
```

- `id`: 32 lowercase hex characters, assigned by the server, like a band id.
- `enabled`: whether the daemon may ask the service.
- `name`: text shown in the panel. When it is empty the panel shows type, host and path joined by hyphens: `https://example.com/foo/bar`, OpenAI compatible, is `openai-example.com-foo-bar`. The file keeps the empty name, so the shown one follows type and address.
- `type`: `openai` (OpenAI compatible) or `anthropic` (Anthropic compatible).
- `url`: base address, required. The pair of type and address is unique; case of the host and trailing slashes are ignored in the comparison.
- `model`: may be empty for a service that is saved and not in use.
- `reasoningEffort` (optional): the level to send. Omitted means the model's own default. For `openai` any value matching `^[A-Za-z0-9_-]{1,32}$` is valid, because servers define their own names; for `anthropic` it is one of the standard levels.
- `temperature` (optional): 0.75 to 2, set in the file. When it is absent the model uses its own.
- `sessionHeader` (optional): `true` adds `x-opencode-session` to each text request.
- `active` is the id of an entry in `services`. An empty list goes with an empty `active`; generation then reports `no enabled text service with a model`.

A new installation starts with one enabled `openai` service without a name at `http://localhost:8080/api/v1`, with an empty model and the model's own default level.

## Service types

The user wants one selector with two entries, and code that treats every service alike: behaviour follows the type, the session option and what the server declares in its replies.

| Type | Label | API | AI SDK provider |
|---|---|---|---|
| `openai` | OpenAI compatible | chat completions, then Responses | `@ai-sdk/openai-compatible`, `@ai-sdk/open-responses` |
| `anthropic` | Anthropic compatible | Messages | `@ai-sdk/anthropic` |

An `openai` service starts from chat completions, which every compatible server offers. When the first request gets 400 or 404, the client repeats it on Responses, because some models and levels are served there alone. The first API that answers stays in use until the settings change. A text request of aiCast is a single exchange, and chat covers it: tools and stored conversations are what Responses is for. OpenAI also stores Responses for at least 30 days by default, while on chat the project's setting decides.

The AI SDK builds every request body and reads every reply. Every text request carries `User-Agent: aiCast/<version from package.json>`, followed by the AI SDK's own suffix. Headers go through the `headers` option of `generateText`, per request: a `User-Agent` set on the provider is overwritten by the SDK's own, and set on the call it comes first.

A temperature is sent only when the file sets it, because several models refuse the field: OpenAI's reasoning models, current Claude models, and 9 of the 33 text models of OpenCode Go.

Anthropic's API needs an output limit in each request. aiCast sends 32000 tokens, room for a song and its thinking, and the SDK lowers it for the Claude models that take less.

### Failure

A request that ends in failure sets `enabled` to `false` on its service, saves the configuration, logs the reason and reports it in `/api/status`. The daemon stops asking that service until the person ticks *Enabled* and saves. The AI SDK first repeats, twice, a request that may pass on its own: connection problems, 408, 409, 429 and 5xx, with the pause the service asks for or 2 and 4 seconds. A reply that arrives and cannot be used, such as one without a title, leaves the service on: the generator asks again after 30 seconds.

The failure counts only while the client that met it is the current one. Saved settings build a new client, so a late failure of the old one leaves the new settings alone.

The service in use is the first one that is enabled and has an address and a model, in list order from `active`, wrapping around. After a failure the daemon builds the client of the next one from the saved configuration and logs `<model> takes over`. The generator tries again with it; the failed request is not repeated. `active` keeps the person's choice, so the chosen service is in use again as soon as it is enabled.

With no usable service, songs with a saved text get their audio, the songs that are ready play once each and then the stream waits. Themes and existing bands can be edited. Creating a band needs a service.

### Session option

The checkbox `Send session header (OpenCode Go)` sets `sessionHeader`. Each aiCast request is one conversation, so each gets a new random UUID.

### OpenCode Go

Checked on 2026-12-22 and 2026-12-23:

- A text request with no `x-opencode-session` gets HTTP 400 `MissingSessionID`. The documentation asks for a stable id per conversation, and for a client that identifies itself in `User-Agent`.
- "Every API serves every paid and Go text model": `https://opencode.ai/inference/go/openai/v1` answers chat and Responses, `https://opencode.ai/inference/go/anthropic/v1` answers Messages.
- The model list is public. A valid key is accepted on it and a wrong one gets 401. The OpenAI list declares output modalities and thinking levels; the Anthropic list holds ids and names only.
- The service is described as meant for coding agents, with monitored traffic. The user knows this and wants the support.

### Model list

`GET <address>/models`, with the credentials of the type: `Authorization: Bearer` for `openai`, `x-api-key` and `anthropic-version` for `anthropic`, which also asks for 1000 entries because that API pages by 20. Entries that declare output modalities without text (`modalities.output` or `architecture.output_modalities`) are left out.

## Thinking level

### Reading the levels

Model discovery returns, for each model, the declared levels when the server gives them. The reader recognizes the shape of the reply, whatever the service type:

| Source | Field | Reading |
|---|---|---|
| OpenCode model list | `capabilities.reasoning` | `effort` is the list; `toggle: true` adds `none`; `supported: false`, or neither `effort` nor `toggle`, means no levels; `default.value` is the default |
| Anthropic model list | `capabilities.effort`, `capabilities.thinking` | the levels marked `supported`, plus `none` when `thinking.types.disabled` is supported; thinking unsupported means no levels; thinking without effort levels declares nothing |
| OpenRouter model list | `reasoning` | `supported_efforts` is the list, `null` means all standard levels; when the field is absent the list is `none`; `mandatory: true` removes `none`; `default_effort` is the default; a missing `reasoning` object next to a `supported_parameters` list without `reasoning` means no levels |

When the list entry of the selected model declares nothing, the service is asked for that model, on the same origin, with these requests in parallel; the first one that gives levels, in this order, wins:

| Server | Request | Field |
|---|---|---|
| Ollama | `POST <origin>/api/show` with `{ "model": id }` | `thinking.values` (`false` reads as `none`, `true` is skipped), `thinking.default` |
| LM Studio | `GET <origin>/api/v1/models` | `capabilities.reasoning.allowed_options` of the entry with that `key` (`off` reads as `none`, `on` is skipped), `default` |
| llama.cpp | `GET <origin>/props` | `chat_template_caps.reasoning_effort_levels`, plus `none` |

A reply that is missing, late or of another shape counts as "nothing declared". The discovery timeout of 8 seconds covers these requests as well.

Results have three cases: a list of levels; an empty list (the model has no levels); nothing declared. Lists are ordered from least to most: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, then any other name in the server's order.

### Sending the level

The AI SDK writes the level in the format of the API:

| API | Passed as | Written by the SDK |
|---|---|---|
| chat | provider option `reasoningEffort` | `"reasoning_effort": "<level>"` |
| Responses | provider option `reasoningEffort` | `"reasoning": { "effort": "<level>" }` |
| Messages | `reasoning` | effort level, thinking budget or `disabled`, by model |

With no level chosen the option is left out.

Measured against a local server with `ai` 7.1.18, `@ai-sdk/openai-compatible` 3.0.111, `@ai-sdk/open-responses` 2.0.105 and `@ai-sdk/anthropic` 4.0.127:

- On chat and Responses the provider option delivers the level for every model name tried, and also level names outside the standard list. The SDK's shared `reasoning` option turns such a name into `low` on Responses.
- On Messages the shared `reasoning` option gives adaptive thinking with an effort to recent Claude models and a thinking budget to Claude Haiku 4.5 and to names the SDK does not know. It takes the standard levels only.

Known limits: LM Studio documents the level for its native chat route, and its documentation is silent about the OpenAI-compatible routes that aiCast calls. A complete OpenCode Go answer has not been seen yet: the key available on 2026-12-23 had used up its quota.

## Logs

The `llm` lines name the model: the request with its API and level, what the model wrote (band name, song title, length), a reply that cannot be used or was cut short, a failure with its status and the explanation given by the service, and the model that takes over. The AI SDK's warnings, such as a parameter it left out, go to the same log. Text from outside is reduced to one line of at most 300 characters, and an API key repeated in the explanation of a failure is replaced by `***`.

## HTTP API

- `GET /api/config`: `text.active` and `text.services`, each service with `apiKeySet` in place of `apiKey`.
- `PUT /api/settings`: when `text` is present it is the whole new value, `{ active, services }`. An entry with a known `id` updates that service; an entry with no `id` is new and gets one; a saved service missing from the list is deleted with its key. `active` is an id, or the zero-based position of an entry given as a number. The active service must have a model. The API key rule applies per service: a string replaces the key, `""` clears it, an omitted key is kept while the origin is unchanged and cleared when it changes. An omitted `temperature` keeps the saved one.
- `POST /api/text/models` with `{ id?, type, url?, apiKey? }`: returns `{ models: [ { id, levels?, defaultLevel? } ] }`, sorted by id. `levels` is absent when nothing is declared. An omitted key uses the saved key of service `id` when the origin matches.
- `POST /api/text/levels` with the same fields plus `model`: returns `{ levels?, defaultLevel? }` from the per-model requests above. The panel calls it only when the list entry declares nothing.
- `GET /api/status`: `textApi` is `chat`, `responses` or `messages`, present once the API is known. `textService` is the id of the service in use, present while there is one. `textErrors` lists `{ service, reason }` for each service the daemon turned off, with the latest reason, and is empty once the text settings are saved.
- `PUT /api/bands` needs an enabled text service with a model only when the list holds a new band; themes and edits of saved bands are stored with the service off.
- A request body that is not a JSON object gets 400 `Invalid request: expected a JSON object`. `POST /api/totalplays/reset` ignores the body.

Saving settings applies the service in use to the next LLM request. Songs whose text is already saved keep it.

## Panel

Endpoints tab, text part, with the project's Pure.css classes and the card style of the Bands tab:

```
TEXT IN USE
Service [ Home server   v ]  Model [ qwen3-8b        v ]  Thinking [ high (default) v ]  [Refresh]
Text API: chat
In use now: Home server (qwen3-8b)

TEXT SERVICES
+--------------------------------------------------------------------------------+
| [x] Enabled                                                                     |
| Name [ Home server ]  Type [ OpenAI compatible v ]                    [Remove]  |
| URL  [ http://localhost:8080/api/v1 ]  API key [          ]                     |
| [ ] Send session header (OpenCode Go)                                           |
+--------------------------------------------------------------------------------+
| [ ] Enabled                                                                     |
| Disabled after an error: invalid response (status 401): Invalid API key          |
| Name [             ]  Type [ Anthropic compatible v ]                 [Remove]  |
| URL  [ https://opencode.ai/inference/go/anthropic/v1 ]  API key [          ]    |
| [x] Send session header (OpenCode Go)                                           |
+--------------------------------------------------------------------------------+
[Add service]                                                  [Save Endpoints]
```

- An empty Name field shows the type, host and path name as its placeholder.
- `In use now: <name> (<model>)` shows while the service in use differs from the saved choice; the *Service* list keeps showing the choice.
- A service that is off carries `(disabled)` before its name in the *Service* list, and its card shows the reason when the daemon turned it off.
- Ticking *Enabled* again holds until the next failure, whatever the status polls still report.
- A save button is disabled only while its save runs; the server explains a refused save.
- Choosing a service shows its remembered model and level and loads its model list.
- The Thinking list starts with `Model default`, followed by the levels; the declared default is marked `(default)`.
- Empty list: the control is disabled and reads `Not available for this model`. With a saved level it stays usable, and the same text shows as a note.
- Nothing declared: all standard levels, with the note `Standard list: the server gives no list for this model.`
- After a model change, a level outside the new list becomes `Model default`. A saved level outside the list stays visible as `<level> (not listed)` until the person changes it.
- Removing the chosen service selects the first remaining one.
- A single Save stores services and choice together.

## Validation

`backend/src/schema.ts` holds one `zod` schema for the whole configuration, bands and themes included. The file at startup and the candidate configuration of every `PUT` go through it, so each problem has one message, always with the full field path: `listen.port must be an integer between 1 and 65535`, `themes[1].band references an unknown bandKey`. All problems are reported together. Members outside the schema are dropped. Validation replies have the form `{ errors: string[] }`, other error replies `{ error: string }`, and `frontend/src/error-messages.ts` lists the same texts.

## Tests

Written first, in the existing AVA suite:

- a failed request turns its service off, once, the next usable service takes over, and a late failure of a replaced client changes nothing;
- a file with several problems is refused with one message for each;
- each API sends the level in its field, sends no field for the model default, keeps the system message, and sends a temperature only when the file sets it;
- the session header is present with a different id per request when the option is on; every request starts its `User-Agent` with `aiCast/`;
- each declaration format above is read from a sample reply, including no levels, `mandatory`, and broken replies;
- keys: per-service rules, deletion with the service, absence from every response and log, also when a service echoes the key;
- log lines naming the model for a request, a result, an unusable reply and a failure;
- panel: switching service restores its model and level, the three cases of the Thinking list, add and remove;
- the whole suite and a live run of the daemon against local stub servers, one per format.

## Left to the builder

File layout inside `backend/src`, internal names, the split of the panel template, and the wording of errors for new fields.
