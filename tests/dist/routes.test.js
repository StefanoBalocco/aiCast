import test from 'ava';
import { Routes } from '#dist/routes.js';
import { Keys } from '#dist/keys.js';
import { AsyncQueue } from '#dist/queue.js';
import path from 'node:path';
async function noopFetch() {
    return new Response('', { status: 200 });
}
function makeMockDeps() {
    const sk = Keys.bandKey('dark pop', 'en');
    return {
        configStore: {
            config: {
                stationName: 'Test Station',
                listen: { host: '127.0.0.1', port: 8008 },
                dataDir: './data',
                bands: [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }],
                themes: [{ band: sk, prompt: 'rain', enabled: true }],
                audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
                text: { url: 'http://localhost:8080/api/v1', apiKey: 'test-key', model: 'gpt-4' },
                generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
            },
            load: async () => { },
            save: async () => { },
            bandNameOf: () => undefined,
            setBandName: async () => { },
            entryForBandKey: () => ({ prompt: 'dark pop', language: 'en', bandName: '', comment: '' })
        },
        stateStore: {
            load: async () => { },
            slotPlays: () => 0,
            entryPlays: () => 0,
            setLastPlayedIndex: async () => { },
            reset: async () => { },
            resetSlot: async () => { },
            getCursor: () => undefined
        },
        broadcaster: {
            listeners: 0,
            onAir: false,
            current: null,
            addListener: () => () => { }
        },
        generator: {
            generating: false,
            readyCount: async () => 0,
            kick: () => { }
        },
        fetchImpl: noopFetch,
        llmQueue: new AsyncQueue(),
        publicDir: '/tmp'
    };
}
test('createApp() returns Hono instance', (t) => {
    const app = Routes.createApp(makeMockDeps());
    t.truthy(app);
});
test('GET /api/config returns 200 with bandKey and themeKey', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'Band1', comment: '' }];
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }, { band: sk, enabled: true }];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/config');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.bands.length, 1);
    t.is(body.bands[0].bandKey, sk);
    t.is(body.bands[0].prompt, 'dark pop');
    t.is(body.bands[0].bandName, 'Band1');
    t.is(body.themes.length, 2);
    t.is(body.themes[0].band, sk);
    t.is(body.themes[0].themeKey, Keys.themeKey('rain'));
    t.is(body.themes[1].band, sk);
    t.is(body.themes[1].themeKey, 'instrumental');
});
test('GET /api/config drops orphaned themes', async (t) => {
    const deps = makeMockDeps();
    const sk1 = Keys.bandKey('test1', 'en');
    const orphanSk = Keys.bandKey('nonexistent', 'en');
    deps.configStore.config.bands = [{ prompt: 'test1', language: 'en', bandName: 'Band1', comment: '' }];
    deps.configStore.config.themes = [{ band: sk1, prompt: 'theme1', enabled: true }, { band: orphanSk, prompt: 'orphan', enabled: true }];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/config');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.themes.length, 1);
    t.is(body.themes[0].band, sk1);
});
test('PUT /api/bands creates new bands and generates name via LLM', async (t) => {
    const deps = makeMockDeps();
    let savedConfig = null;
    deps.configStore.save = async (config) => { savedConfig = config; deps.configStore.config = config; };
    deps.fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Generated Name' } }] }), { status: 200 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ prompt: 'new band', language: 'en', comment: 'test' }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.bands.length, 1);
    t.is(body.bands[0].bandName, 'Generated Name');
    t.is(body.bands[0].prompt, 'new band');
    t.is(body.bands[0].comment, 'test');
    t.is(body.bands[0].bandKey, Keys.bandKey('new band', 'en'));
    t.truthy(savedConfig);
    t.is(savedConfig.bands.length, 1);
    t.is(savedConfig.bands[0].prompt, 'new band');
    t.falsy(savedConfig.bands[0].bandKey);
});
test('PUT /api/bands ignores client-supplied bandName for new band', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.save = async (config) => { deps.configStore.config = config; };
    deps.fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'LLM Generated Name' } }] }), { status: 200 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ prompt: 'test', language: 'en', bandName: 'Provided Name' }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.bands[0].bandName, 'LLM Generated Name');
});
test('PUT /api/bands reuses existing bandName without bandName in payload', async (t) => {
    const deps = makeMockDeps();
    const oldKey = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'Existing Name', comment: '' }];
    deps.configStore.config.themes = [{ band: oldKey, prompt: 'rain', enabled: true }];
    deps.configStore.save = async (config) => { deps.configStore.config = config; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ bandKey: oldKey, prompt: 'dark pop', language: 'en' }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.bands[0].bandName, 'Existing Name');
});
test('PUT /api/bands ignores client-supplied bandName for existing band', async (t) => {
    const deps = makeMockDeps();
    const oldKey = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'Stored Name', comment: '' }];
    deps.configStore.config.themes = [{ band: oldKey, prompt: 'rain', enabled: true }];
    deps.configStore.save = async (config) => { deps.configStore.config = config; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ bandKey: oldKey, prompt: 'dark pop', language: 'en', bandName: 'Hijack Name' }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.bands[0].bandName, 'Stored Name');
});
test('PUT /api/bands treats unknown submitted bandKey as new and generates name', async (t) => {
    const deps = makeMockDeps();
    const unknownKey = Keys.bandKey('unknown', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'Existing', comment: '' }];
    deps.configStore.config.themes = [];
    deps.configStore.save = async (config) => { deps.configStore.config = config; };
    deps.fetchImpl = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Brand New Name' } }] }), { status: 200 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ bandKey: unknownKey, prompt: 'unknown', language: 'en', bandName: 'Ignored Name' }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.bands[0].bandName, 'Brand New Name');
});
test('PUT /api/bands rejects duplicate computed bandKeys', async (t) => {
    const deps = makeMockDeps();
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ prompt: 'same prompt', language: 'en' }, { prompt: 'same prompt', language: 'en' }] }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.true(Array.isArray(body.errors));
    t.true(body.errors.some((e) => e.includes('Duplicate')));
});
test('PUT /api/bands rejects empty prompt', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ prompt: '', language: 'en' }] }) });
    t.is(response.status, 400);
});
test('PUT /api/bands rejects invalid language', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ prompt: 'test', language: 'toolong' }] }) });
    t.is(response.status, 400);
});
test('PUT /api/bands aborts save on LLM failure', async (t) => {
    const deps = makeMockDeps();
    let saveAttempted = false;
    deps.configStore.save = async () => { saveAttempted = true; throw new Error('save should not be called'); };
    deps.fetchImpl = async () => new Response('error', { status: 500 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ prompt: 'new band', language: 'en' }] }) });
    t.is(response.status, 500);
    t.false(saveAttempted);
});
test('PUT /api/themes saves themes and returns themeKey', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'Band', comment: '' }];
    let savedConfig = null;
    deps.configStore.save = async (config) => { savedConfig = config; deps.configStore.config = config; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: sk, prompt: 'rain', enabled: true }, { band: sk, enabled: true }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.themes.length, 2);
    t.is(body.themes[0].themeKey, Keys.themeKey('rain'));
    t.is(body.themes[0].band, sk);
    t.is(body.themes[1].themeKey, 'instrumental');
    t.truthy(savedConfig);
    t.is(savedConfig.themes.length, 2);
    t.falsy(savedConfig.themes[0].themeKey);
});
test('PUT /api/themes rejects unknown band key', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.bands = [];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: 'unknown', prompt: 'test', enabled: true }] }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.true(body.errors.some((e) => e.includes('unknown')));
});
test('PUT /api/themes trims and omits empty prompt', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
    let savedConfig = null;
    deps.configStore.save = async (config) => { savedConfig = config; deps.configStore.config = config; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: sk, prompt: '  ', enabled: true }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.themes[0].themeKey, 'instrumental');
    t.falsy(savedConfig.themes[0].prompt);
});
test('PUT /api/settings saves scalar settings without touching bands/themes', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'Band1', comment: '' }];
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }];
    let savedConfig = null;
    deps.configStore.save = async (config) => { savedConfig = config; deps.configStore.config = config; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'New Station', listen: { host: '0.0.0.0', port: 9000 }, audio: { url: 'http://localhost:8001', apiKey: 'k', api: 'acestep' }, text: { url: 'http://localhost:8080/api/v1', apiKey: 't', model: 'gpt-4' }, generation: { audioDuration: 120, inferenceSteps: 10, quality: 5, lookahead: 2 } }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.stationName, 'New Station');
    t.is(body.listen.port, 9000);
    t.is(body.generation.audioDuration, 120);
    t.is(body.generation.quality, 5);
    t.truthy(savedConfig);
    t.is(savedConfig.bands.length, 1);
    t.is(savedConfig.bands[0].prompt, 'dark pop');
    t.is(savedConfig.themes.length, 1);
    t.is(savedConfig.themes[0].band, sk);
});
test('PUT /api/settings rejects request with bands', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'X', bands: [{ prompt: 'test', language: 'en' }] }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('PUT /api/settings rejects request with themes', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'Y', themes: [{ band: 'x', prompt: 'y', enabled: true }] }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('PUT /api/settings validates and rejects invalid values', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: '', listen: { host: '127.0.0.1', port: -1 } }) });
    t.is(response.status, 400);
});
test('PUT /api/settings accepts empty quality as undefined', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ generation: { audioDuration: 120, inferenceSteps: 10, quality: '', lookahead: 2 } }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.generation.quality, undefined);
});
test('PUT /api/settings rejects out-of-range quality', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ generation: { audioDuration: 120, inferenceSteps: 10, quality: 20, lookahead: 2 } }) });
    t.is(response.status, 400);
});
test('PUT /api/settings sets and clears streamListen', async (t) => {
    const deps = makeMockDeps();
    let saved;
    deps.configStore.save = async (c) => { saved = c; deps.configStore.config = c; };
    const app = Routes.createApp(deps);
    const set = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ streamListen: { host: '0.0.0.0', port: 9000 } }) });
    t.is(set.status, 200);
    t.deepEqual(saved.streamListen, { host: '0.0.0.0', port: 9000 });
    const clear = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ streamListen: null }) });
    t.is(clear.status, 200);
    t.is(saved.streamListen, undefined);
});
test('PUT /api/themes accepts and echoes per-theme audioDuration', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    const app = Routes.createApp(deps);
    const response = await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: sk, prompt: 'rain', enabled: true, audioDuration: 120 }] }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.themes[0].audioDuration, 120);
});
test('PUT /api/themes rejects bad audioDuration', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    const app = Routes.createApp(deps);
    const response = await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: sk, prompt: 'rain', enabled: true, audioDuration: 5 }] }) });
    t.is(response.status, 400);
});
test('POST /api/reset with {} resets all', async (t) => {
    const deps = makeMockDeps();
    let resetArg = 'unset';
    deps.stateStore.reset = async (arg) => { resetArg = arg; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
    t.is(response.status, 204);
    t.is(resetArg, undefined);
});
test('POST /api/reset with { band } resets band', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
    let resetArg = 'unset';
    deps.stateStore.reset = async (arg) => { resetArg = arg; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: sk }) });
    t.is(response.status, 204);
    t.is(resetArg, sk);
});
test('POST /api/reset with { band, theme } resets slot', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
    let capturedBKey = 'unset';
    let capturedTKey = 'unset';
    deps.stateStore.resetSlot = async (b, tKey) => { capturedBKey = b; capturedTKey = tKey; };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: sk, theme: 'rain' }) });
    t.is(response.status, 204);
    t.is(capturedBKey, sk);
    t.is(capturedTKey, Keys.themeKey('rain'));
});
test('POST /api/reset { theme } without band returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: 'rain' }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.true(body.error.includes('theme without band'));
});
test('POST /api/reset with array [] returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([]) });
    t.is(response.status, 400);
});
test('POST /api/reset with number 0 returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(0) });
    t.is(response.status, 400);
});
test('POST /api/reset with empty string "" returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify('') });
    t.is(response.status, 400);
});
test('POST /api/reset with null returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(null) });
    t.is(response.status, 400);
});
test('POST /api/reset with { all: true } returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ all: true }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('POST /api/reset with { band, extra: true } returns 400', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: sk, extra: true }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('POST /api/reset with { band, theme, extra: true } returns 400', async (t) => {
    const deps = makeMockDeps();
    const sk = Keys.bandKey('dark pop', 'en');
    deps.configStore.config.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: sk, theme: 'rain', extra: true }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('POST /api/reset with { band: 123 } returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: 123 }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('POST /api/reset with { band: "x", theme: 123 } returns 400', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: 'x', theme: 123 }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.truthy(body.error);
});
test('POST /api/reset unknown band returns 400', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.bands = [];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ band: 'nonexistent' }) });
    t.is(response.status, 400);
    const body = await response.json();
    t.true(body.error.includes('Unknown'));
});
test('LLM includes default temperature 0.75 in chat payload', async (t) => {
    let capturedPayload = null;
    const fakeFetch = async (_url, init) => {
        capturedPayload = JSON.parse(init?.body?.toString() ?? '{}');
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Test Band' } }] }), { status: 200 });
    };
    const { LlmClient } = await import('#dist/llm.js');
    const client = new LlmClient({ url: 'http://localhost:8080/api/v1', apiKey: '', model: 'gpt-4' }, fakeFetch);
    await client.bandName('dark pop', 'en');
    t.is(capturedPayload.temperature, 0.75);
});
test('LLM includes custom temperature in chat payload', async (t) => {
    let capturedPayload = null;
    const fakeFetch = async (_url, init) => {
        capturedPayload = JSON.parse(init?.body?.toString() ?? '{}');
        return new Response(JSON.stringify({ choices: [{ message: { content: 'Test Band' } }] }), { status: 200 });
    };
    const { LlmClient } = await import('#dist/llm.js');
    const client = new LlmClient({ url: 'http://localhost:8080/api/v1', apiKey: '', model: 'gpt-4', temperature: 1.5 }, fakeFetch);
    await client.bandName('dark pop', 'en');
    t.is(capturedPayload.temperature, 1.5);
});
test('GET /api/status returns 200', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/status');
    t.is(response.status, 200);
});
test('GET / returns 200 with panel HTML', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/');
    t.is(response.status, 200);
    const body = await response.text();
    t.true(body.includes('id="tpl"') && body.includes('/public/panel.js'));
});
test('GET /stream returns icy-name header always', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/stream');
    t.true(response.headers.has('icy-name'));
});
test('GET /stream returns icy-metaint only when Icy-MetaData: 1', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const responseWithMeta = await app.request('/stream', { headers: { 'Icy-MetaData': '1' } });
    t.true(responseWithMeta.headers.has('icy-metaint'));
    const responseWithoutMeta = await app.request('/stream');
    t.false(responseWithoutMeta.headers.has('icy-metaint'));
});
test('createApp omits /stream when includeStream is false', async (t) => {
    const deps = makeMockDeps();
    deps.includeStream = false;
    const app = Routes.createApp(deps);
    const response = await app.request('/stream');
    t.is(response.status, 404);
});
test('createApp serves /stream by default', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/stream');
    t.is(response.status, 200);
    t.is(response.headers.get('Content-Type'), 'audio/mpeg');
});
test('createStreamApp serves only /stream', async (t) => {
    const app = Routes.createStreamApp(makeMockDeps());
    const stream = await app.request('/stream');
    t.is(stream.status, 200);
    const config = await app.request('/api/config');
    t.is(config.status, 404);
});
test('GET /public/panel.js serves the static asset', async (t) => {
    const deps = makeMockDeps();
    deps.publicDir = path.join(process.cwd(), 'public');
    const app = Routes.createApp(deps);
    const response = await app.request('/public/panel.js');
    t.is(response.status, 200);
    const body = await response.text();
    t.true(body.includes('handlersPermanentAdd'));
    t.false(body.includes("data.errors || data.error ? [ data.error ]"), 'precedence-buggy expression must be absent');
    t.true(body.includes("data.errors || ( data.error ? [ data.error ] : [ 'Save failed' ] )"), 'fixed expression with correct precedence must be present');
});
test('GET /public/aicast.css serves the static asset', async (t) => {
    const deps = makeMockDeps();
    deps.publicDir = path.join(process.cwd(), 'public');
    const app = Routes.createApp(deps);
    const response = await app.request('/public/aicast.css');
    t.is(response.status, 200);
});
test('GET /api/status has counts array with prompt, language, bandName, slots with enabled field', async (t) => {
    const deps = makeMockDeps();
    const sk1 = Keys.bandKey('test1', 'en');
    const sk2 = Keys.bandKey('test2', 'en');
    deps.configStore.config.bands = [
        { prompt: 'test1', language: 'en', bandName: 'Test Band', comment: '' },
        { prompt: 'test2', language: 'en', bandName: 'Quiet Band', comment: '' }
    ];
    deps.configStore.config.themes = [{ band: sk1, prompt: 'theme1', enabled: true }, { band: sk1, prompt: 'theme2', enabled: false }, { band: sk2, enabled: true }];
    deps.configStore.entryForBandKey = (bKey) => {
        if (bKey === sk1)
            return { prompt: 'test1', language: 'en', bandName: 'Test Band', comment: '' };
        if (bKey === sk2)
            return { prompt: 'test2', language: 'en', bandName: 'Quiet Band', comment: '' };
        return undefined;
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.true(Array.isArray(body.counts));
    t.is(body.counts.length, 2);
    t.is(body.counts[0].prompt, 'test1');
    t.is(body.counts[0].bandName, 'Test Band');
    t.true(Array.isArray(body.counts[0].slots));
    t.is(body.counts[0].slots.length, 2);
    t.is(body.counts[0].slots[0].name, 'theme1');
    t.is(body.counts[0].slots[0].enabled, true);
    t.is(body.counts[0].slots[1].name, 'theme2');
    t.is(body.counts[0].slots[1].enabled, false);
    t.is('number', typeof body.counts[0].slots[0].plays);
    t.is(body.counts[1].slots.length, 1);
    t.is(body.counts[1].slots[0].name, '[instrumental]');
    t.is(body.counts[1].slots[0].enabled, true);
});
//# sourceMappingURL=routes.test.js.map