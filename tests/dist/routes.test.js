import test from 'ava';
import { HTTPException } from 'hono/http-exception';
import { Routes } from '#backend/routes.js';
import { ConfigStore } from '#backend/config.js';
import { Keys } from '#backend/keys.js';
import { AsyncQueue } from '#backend/queue.js';
import { Shared } from '#backend/shared.js';
import { StateStore } from '#backend/state.js';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearShared, memoryStore, testBandId, textConfig, textServiceId } from './fixtures.js';
async function noopFetch() {
    return new Response('', { status: 200 });
}
function makeFakeLlm(styleResult = 'dark pop', nameResult = 'Generated Name') {
    const calls = [];
    return {
        calls,
        llm: {
            style: async (description, language) => {
                calls.push({ method: 'style', args: [description, language] });
                return styleResult;
            },
            bandName: async (style, language) => {
                calls.push({ method: 'bandName', args: [style, language] });
                return nameResult;
            }
        }
    };
}
function submitted(overrides = {}) {
    const { apiKey, ...service } = textConfig().services[0];
    return { ...service, ...overrides };
}
async function putSettings(app, body) {
    return app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
function makeMockDeps() {
    const sk = testBandId('dark pop', 'en');
    const configStore = memoryStore(textConfig({ apiKey: 'test-key' }));
    Object.assign(configStore.config, {
        stationName: 'Test Station',
        bands: [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }],
        themes: [{ band: sk, prompt: 'rain', enabled: true }]
    });
    const mock = {
        configStore,
        stateStore: {
            load: async () => { },
            slotPlays: () => 0,
            setLastPlayedIndex: async () => { },
            reset: async () => { },
            resetSlot: async () => { },
            getCursor: () => undefined,
            getNext: () => undefined,
            setNext: async () => { },
            clearNext: async () => { },
            resetTotalPlays: async () => { },
            totalPlays: 0
        },
        broadcaster: {
            listeners: 0,
            onAir: false,
            addListener: () => () => { },
            kick: () => { }
        },
        generator: {
            generating: false,
            clearAudioError: () => { },
            themeErrors: [],
            clearThemeErrors: () => { },
            readyCount: async () => 0,
            kick: () => { }
        },
        fetchImpl: noopFetch,
        llm: () => makeFakeLlm().llm,
        llmQueue: new AsyncQueue(),
        wwwDir: '/tmp'
    };
    return mock;
}
test('createApp() returns Hono instance', (t) => {
    const app = Routes.createApp(makeMockDeps());
    t.truthy(app);
});
test('a request other than GET kicks the generator and the broadcaster', async (t) => {
    const deps = makeMockDeps();
    const kicks = [];
    Object.assign(deps.generator, { kick: () => { kicks.push('generator'); } });
    Object.assign(deps.broadcaster, { kick: () => { kicks.push('broadcaster'); } });
    const app = Routes.createApp(deps);
    await app.request('/api/config');
    await app.request('/api/status');
    t.deepEqual(kicks, []);
    await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [] }) });
    t.deepEqual(kicks, ['generator', 'broadcaster']);
    await app.request('/api/next', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    t.deepEqual(kicks, ['generator', 'broadcaster', 'generator', 'broadcaster']);
});
const jsonHeaders = { 'Content-Type': 'application/json' };
test('GET /api/config reports saved API keys as flags', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.text.services[0].apiKey = 'saved-text-key';
    deps.configStore.config.audio.apiKey = '';
    const app = Routes.createApp(deps);
    const raw = await (await app.request('/api/config')).text();
    const body = JSON.parse(raw);
    t.false(raw.includes('saved-text-key'));
    t.false('apiKey' in body.text.services[0]);
    t.false('apiKey' in body.audio);
    t.is(body.text.services[0].apiKeySet, true);
    t.is(body.audio.apiKeySet, false);
    t.is(body.text.active, textServiceId);
    t.is(body.text.services[0].model, 'gpt-4');
});
test.serial('PUT /api/settings answers with flags in place of the saved API keys', async (t) => {
    try {
        const deps = makeMockDeps();
        const app = Routes.createApp(deps);
        const response = await putSettings(app, { audio: { apiKey: 'new-audio-key' }, text: { active: textServiceId, services: [submitted({ apiKey: 'new-text-key' })] } });
        const raw = await response.text();
        const body = JSON.parse(raw);
        t.is(response.status, 200);
        t.false(raw.includes('new-audio-key'));
        t.false(raw.includes('new-text-key'));
        t.is(body.audio.apiKeySet, true);
        t.is(body.text.services[0].apiKeySet, true);
        t.is(deps.configStore.config.audio.apiKey, 'new-audio-key');
        t.is(deps.configStore.config.text.services[0].apiKey, 'new-text-key');
    }
    finally {
        clearShared();
    }
});
test.serial('PUT /api/settings applies the API key rule to the audio endpoint and to each service', async (t) => {
    try {
        const rows = [
            ['omitted, same origin', { url: 'http://localhost:8080/api/v2' }, 'test-key'],
            ['omitted, same origin, other type', { type: 'anthropic' }, 'test-key'],
            ['omitted, other origin', { url: 'http://elsewhere:8080/api/v1' }, ''],
            ['replaced', { url: 'http://elsewhere:8080/api/v1', apiKey: 'other' }, 'other'],
            ['cleared', { apiKey: '' }, '']
        ];
        for (const [label, overrides, expected] of rows) {
            const deps = makeMockDeps();
            const app = Routes.createApp(deps);
            const response = await putSettings(app, { text: { active: textServiceId, services: [submitted(overrides)] } });
            t.is(response.status, 200, label);
            t.is(deps.configStore.config.text.services[0].apiKey, expected, label);
        }
        const deps = makeMockDeps();
        deps.configStore.config.audio.apiKey = 'saved-audio-key';
        const app = Routes.createApp(deps);
        await putSettings(app, { audio: { url: 'http://localhost:8001/v2' } });
        t.is(deps.configStore.config.audio.apiKey, 'saved-audio-key');
        await putSettings(app, { audio: { url: 'http://elsewhere:8001' } });
        t.is(deps.configStore.config.audio.apiKey, '');
    }
    finally {
        clearShared();
    }
});
test.serial('PUT /api/settings creates, updates, reorders and deletes services', async (t) => {
    try {
        const deps = makeMockDeps();
        const app = Routes.createApp(deps);
        const added = { id: '', enabled: true, name: '  Go  ', type: 'anthropic', url: ' http://host/v1 ', apiKey: 'go-key', model: ' kimi ', reasoningEffort: ' high ', sessionHeader: true, apiKeySet: true };
        const second = { enabled: false, name: '   ', type: 'openai', url: ' https://openrouter.ai/api/v1 ', model: '', sessionHeader: false };
        const saved = await putSettings(app, { text: { active: 1, services: [submitted({ name: 'Renamed' }), added, second] } });
        t.is(saved.status, 200);
        const config = deps.configStore.config.text;
        const goId = config.services[1].id;
        const routerId = config.services[2].id;
        t.regex(goId, /^[0-9a-f]{32}$/);
        t.regex(routerId, /^[0-9a-f]{32}$/);
        t.not(goId, routerId);
        t.deepEqual(config, { active: goId, services: [
                { id: textServiceId, enabled: true, name: 'Renamed', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: 'test-key', model: 'gpt-4' },
                { id: goId, enabled: true, name: 'Go', type: 'anthropic', url: 'http://host/v1', apiKey: 'go-key', model: 'kimi', reasoningEffort: 'high', sessionHeader: true },
                { id: routerId, enabled: false, name: '', type: 'openai', url: 'https://openrouter.ai/api/v1', apiKey: '', model: '' }
            ] });
        const reordered = await putSettings(app, { text: { active: goId, services: [{ id: goId, enabled: false, name: 'Go', type: 'anthropic', url: 'http://host/v1', model: 'kimi' }] } });
        t.is(reordered.status, 200);
        t.deepEqual(deps.configStore.config.text, { active: goId, services: [{ id: goId, enabled: false, name: 'Go', type: 'anthropic', url: 'http://host/v1', apiKey: 'go-key', model: 'kimi' }] });
        const emptied = await putSettings(app, { text: { active: '', services: [] } });
        t.is(emptied.status, 200);
        t.deepEqual(deps.configStore.config.text, { active: '', services: [] });
        t.is(Shared.instance.llm, undefined);
    }
    finally {
        clearShared();
    }
});
test.serial('PUT /api/settings keeps an omitted temperature and removes an empty level', async (t) => {
    try {
        for (const empty of ['', '  ']) {
            const deps = makeMockDeps();
            deps.configStore.config.text = textConfig({ temperature: 1.5, reasoningEffort: 'low' });
            const app = Routes.createApp(deps);
            const response = await putSettings(app, { text: { active: textServiceId, services: [submitted({ reasoningEffort: empty })] } });
            t.is(response.status, 200);
            t.is(deps.configStore.config.text.services[0].temperature, 1.5);
            t.false('reasoningEffort' in deps.configStore.config.text.services[0]);
        }
        const deps = makeMockDeps();
        const app = Routes.createApp(deps);
        await putSettings(app, { text: { active: textServiceId, services: [submitted({ temperature: 2 })] } });
        t.is(deps.configStore.config.text.services[0].temperature, 2);
    }
    finally {
        clearShared();
    }
});
test('PUT /api/settings reports the text errors and persists nothing', async (t) => {
    const unknown = 'f'.repeat(32);
    const rows = [
        [{ active: textServiceId, services: [submitted({ model: '  ' })] }, ['The text service in use must have a model']],
        [{ active: 0, services: [submitted({ id: '', model: '' })] }, ['The text service in use must have a model']],
        [{ active: textServiceId, services: [submitted(), submitted({ id: unknown })] }, ['text.services[1].id references an unknown service']],
        [{ active: 5, services: [submitted()] }, ['text.active must be the id of a service']],
        [{ active: textServiceId, services: [submitted({ id: 5 })] }, ['text.services[0].id must be 32 lowercase hex characters', 'text.active must be the id of a service']],
        [{ active: textServiceId, services: [submitted({ url: 5, apiKey: 6 })] }, ['text.services[0].url must be a non-empty string', 'text.services[0].apiKey must be a string']],
        [{ active: textServiceId, services: [submitted({ sessionHeader: 'yes' })] }, ['text.services[0].sessionHeader must be a boolean']],
        [{ active: textServiceId, services: [submitted(), submitted({ id: '', url: 'http://LOCALHOST:8080/api/v1/' })] }, ['text.services[1] duplicates text.services[0]: same type and address']],
        [{ active: textServiceId, services: [submitted({ enabled: 'yes' })] }, ['text.services[0].enabled must be a boolean']],
        [{ active: textServiceId, services: [5] }, ['text.services[0] must be an object']],
        [{ active: textServiceId }, ['text.services must be an array']],
        [null, ['text must be an object']]
    ];
    for (const [value, errors] of rows) {
        const deps = makeMockDeps();
        const before = structuredClone(deps.configStore.config);
        const app = Routes.createApp(deps);
        const response = await putSettings(app, { text: value });
        t.is(response.status, 400, JSON.stringify(value));
        t.deepEqual((await response.json()).errors, errors, JSON.stringify(value));
        t.deepEqual(deps.configStore.config, before);
    }
});
test.serial('PUT /api/settings swaps the shared LLM client to the service in use', async (t) => {
    clearShared();
    const originalFetch = globalThis.fetch;
    const urls = [];
    globalThis.fetch = async (input) => {
        urls.push(String(input));
        return new Response('{}', { status: 500 });
    };
    try {
        const deps = makeMockDeps();
        const app = Routes.createApp(deps);
        const response = await putSettings(app, { text: { active: 1, services: [submitted(), { enabled: true, name: 'Other', type: 'openai', url: 'http://localhost:9090/v1', model: 'm' }] } });
        t.is(response.status, 200);
        t.is(Shared.instance.llm.resolvedApi, undefined, 'no request may run before the first use');
        t.deepEqual(urls, []);
        await t.throwsAsync(() => Shared.instance.llm.bandName('dark pop', 'en'));
        t.true(0 < urls.length);
        t.true(urls.every((url) => url.startsWith('http://localhost:9090/v1/')));
    }
    finally {
        globalThis.fetch = originalFetch;
        clearShared();
    }
});
test('POST /api/text/models uses the saved API key only for the saved endpoint origin', async (t) => {
    const deps = makeMockDeps();
    const captured = [];
    deps.fetchImpl = async (_input, init) => {
        captured.push(new Headers(init?.headers).get('authorization'));
        return new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200, headers: jsonHeaders });
    };
    const app = Routes.createApp(deps);
    await app.request('/api/text/models', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ id: textServiceId, type: 'openai', url: 'http://localhost:8080/api/v1' }) });
    await app.request('/api/text/models', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ id: textServiceId, type: 'openai', url: 'http://elsewhere:8080/api/v1' }) });
    t.deepEqual(captured, ['Bearer test-key', null]);
});
async function send(app, method, url, body) {
    return app.request(url, { method, headers: jsonHeaders, body: JSON.stringify(body) });
}
test('every route that reads a body asks for a JSON object', async (t) => {
    const routes = [['PUT', '/api/bands'], ['PUT', '/api/themes'], ['PUT', '/api/settings'], ['POST', '/api/text/models'], ['POST', '/api/text/levels'], ['POST', '/api/audio/models'], ['POST', '/api/reset'], ['POST', '/api/next']];
    const deps = makeMockDeps();
    const before = structuredClone(deps.configStore.config);
    const touched = async () => { throw new Error('state must stay untouched'); };
    Object.assign(deps.stateStore, { reset: touched, resetSlot: touched, setNext: touched, clearNext: touched });
    const app = Routes.createApp(deps);
    for (const [method, url] of routes) {
        for (const raw of ['null', '[]', '5', '"text"', '{', '']) {
            const response = await app.request(url, { method, headers: jsonHeaders, body: raw });
            t.is(response.status, 400, `${url} ${raw}`);
            t.deepEqual(await response.json(), { error: 'Invalid request: expected a JSON object' }, `${url} ${raw}`);
        }
    }
    t.deepEqual(deps.configStore.config, before);
});
test('GET /api/config returns 200 with bandKey alias and themeKey', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.bands = [{ id: sk, style: 'dark pop', name: 'Band1', description: 'notes', language: 'en' }];
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }, { band: sk, enabled: true }];
    const response = await Routes.createApp(deps).request('/api/config');
    const body = await response.json();
    t.is(response.status, 200);
    t.deepEqual(body.bands, [{ bandKey: sk, style: 'dark pop', name: 'Band1', description: 'notes', language: 'en' }]);
    t.deepEqual(body.themes, [{ band: sk, prompt: 'rain', enabled: true, themeKey: Keys.themeKey('rain') }, { band: sk, enabled: true, themeKey: 'instrumental' }]);
});
const firstBand = testBandId('dark pop', 'en');
const secondBand = testBandId('synthwave', 'en');
function savedRow(overrides = {}) {
    return { bandKey: firstBand, style: 'dark pop', name: '', description: 'x', ...overrides };
}
test('PUT /api/bands reports every problem of the list before any LLM request', async (t) => {
    const language = 'bands[0].language must be exactly 2 ISO 639-1 letters';
    const rows = [
        [undefined, ['bands must be an array']],
        [[5], ['bands[0] must be an object']],
        [[{ description: '  ' }], ['bands[0].description must be a non-empty string']],
        [[{ description: 'new', language: 'toolong' }], [language]],
        [[savedRow({ language: 5 })], [language]],
        [[savedRow({ bandKey: secondBand })], ['bands[0].bandKey references an unknown band id']],
        [[savedRow({ bandKey: 'not an id' })], ['bands[0].bandKey references an unknown band id']],
        [[savedRow({ style: ' ' })], ['bands[0].style must be a non-empty string']],
        [[savedRow({ name: 5, description: null })], ['bands[0].name must be a string', 'bands[0].description must be a string']],
        [[savedRow({ style: '' }), savedRow()], ['bands[0].style must be a non-empty string', 'bands[1] duplicates bands[0]: same band id']],
        [[{ description: 'new' }, savedRow({ style: '' })], ['bands[1].style must be a non-empty string']]
    ];
    for (const [bands, errors] of rows) {
        const deps = makeMockDeps();
        const before = structuredClone(deps.configStore.config);
        const fakeLlm = makeFakeLlm();
        deps.llm = () => fakeLlm.llm;
        const response = await send(Routes.createApp(deps), 'PUT', '/api/bands', { bands });
        t.is(response.status, 400, JSON.stringify(bands));
        t.deepEqual(await response.json(), { errors }, JSON.stringify(bands));
        t.is(fakeLlm.calls.length, 0);
        t.deepEqual(deps.configStore.config, before);
    }
});
test('PUT /api/bands writes style then name of every new band with one client', async (t) => {
    const deps = makeMockDeps();
    const fakeLlm = makeFakeLlm('llm style', 'LLM Name');
    let accessorCalls = 0;
    deps.llm = () => {
        accessorCalls++;
        return fakeLlm.llm;
    };
    const response = await send(Routes.createApp(deps), 'PUT', '/api/bands', { bands: [{ description: ' first ', language: ' IT ', style: 'client style', name: 'Client Name' }, { description: 'second', language: '' }] });
    t.is(response.status, 200);
    const body = await response.json();
    const [first, second] = body.bands;
    t.regex(first.bandKey, /^[0-9a-f]{32}$/);
    t.regex(second.bandKey, /^[0-9a-f]{32}$/);
    t.not(first.bandKey, second.bandKey);
    t.deepEqual(body.bands, [
        { bandKey: first.bandKey, style: 'llm style', name: 'LLM Name', description: 'first', language: 'it' },
        { bandKey: second.bandKey, style: 'llm style', name: 'LLM Name', description: 'second', language: 'en' }
    ]);
    t.deepEqual(deps.configStore.config.bands.map((band) => band.id), [first.bandKey, second.bandKey]);
    t.is(accessorCalls, 1);
    t.deepEqual(fakeLlm.calls, [
        { method: 'style', args: ['first', 'it'] },
        { method: 'bandName', args: ['llm style', 'it'] },
        { method: 'style', args: ['second', 'en'] },
        { method: 'bandName', args: ['llm style', 'en'] }
    ]);
});
test('PUT /api/bands edits and removes bands without a text service, dropping the themes of removed ones', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.text = { active: '', services: [] };
    deps.configStore.config.bands.push({ id: secondBand, style: 'synthwave', name: '', description: '' });
    deps.configStore.config.themes.push({ band: secondBand, prompt: 'sun', enabled: true });
    deps.llm = () => undefined;
    const app = Routes.createApp(deps);
    const edited = await send(app, 'PUT', '/api/bands', { bands: [{ bandKey: secondBand, style: ' reggae ', name: ' Kept ', description: ' new ', language: 'FR' }] });
    t.is(edited.status, 200);
    t.deepEqual(await edited.json(), { bands: [{ bandKey: secondBand, style: 'reggae', name: 'Kept', description: 'new', language: 'fr' }] });
    t.deepEqual(deps.configStore.config.themes, [{ band: secondBand, prompt: 'sun', enabled: true }]);
    const emptied = await send(app, 'PUT', '/api/bands', { bands: [] });
    t.is(emptied.status, 200);
    t.deepEqual(deps.configStore.config.bands, []);
    t.deepEqual(deps.configStore.config.themes, []);
});
test('PUT /api/bands needs an enabled text service with a model to create a band', async (t) => {
    const deps = makeMockDeps();
    deps.llm = () => undefined;
    const response = await send(Routes.createApp(deps), 'PUT', '/api/bands', { bands: [{ description: 'new band' }] });
    t.is(response.status, 400);
    t.deepEqual(await response.json(), { error: 'An enabled text service with a model is required to create a band' });
    t.is(deps.configStore.config.bands.length, 1);
});
test('PUT /api/bands stops at the first LLM failure and saves nothing', async (t) => {
    for (const failing of ['style', 'bandName']) {
        const deps = makeMockDeps();
        let calls = 0;
        const answer = (method) => async () => {
            calls++;
            if (failing === method) {
                throw new Error('LLM down');
            }
            return 'dark pop';
        };
        deps.llm = () => ({ style: answer('style'), bandName: answer('bandName') });
        const response = await send(Routes.createApp(deps), 'PUT', '/api/bands', { bands: [{ description: 'first' }, { description: 'second' }] });
        t.is(response.status, 500);
        t.deepEqual(await response.json(), { error: 'Band generation failed' });
        t.is(calls, 'style' === failing ? 1 : 2);
        t.is(deps.configStore.config.bands.length, 1);
    }
});
test('a deferred bands save preserves a settings save completed while its LLM was pending, in memory, on disk, and via the API', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-race-bands-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const initial = ConfigStore.defaultConfig();
        initial.stationName = 'Pre Race Station';
        initial.text = textConfig();
        await fs.writeFile(configPath, JSON.stringify(initial, null, '\t'));
        const store = new ConfigStore(configPath);
        await store.load();
        const deps = makeMockDeps();
        deps.configStore = store;
        let resolveStyle = () => { };
        const styleGate = new Promise((resolve) => { resolveStyle = resolve; });
        deps.llm = () => ({
            style: async () => styleGate,
            bandName: async () => 'Race Name'
        });
        const app = Routes.createApp(deps);
        const bandsRequest = Promise.resolve(app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ description: 'race band', language: 'en' }] }) }));
        const settingsResponse = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'Race Station' }) });
        t.is(settingsResponse.status, 200);
        resolveStyle('race pop');
        const bandsResponse = await bandsRequest;
        t.is(bandsResponse.status, 200);
        const bandsBody = await bandsResponse.json();
        t.is(bandsBody.bands[0].style, 'race pop');
        t.is(bandsBody.bands[0].name, 'Race Name');
        t.is(store.config.stationName, 'Race Station');
        t.is(store.config.bands.length, 1);
        t.is(store.config.bands[0].style, 'race pop');
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDisk.stationName, 'Race Station');
        t.is(onDisk.bands[0].style, 'race pop');
        const configResponse = await app.request('/api/config');
        const configBody = await configResponse.json();
        t.is(configBody.stationName, 'Race Station');
        t.is(configBody.bands[0].style, 'race pop');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('a themes save completing after a blocked settings save preserves the settings change in memory, on disk, and via the API', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-race-themes-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const sk = testBandId('dark pop', 'en');
        const initial = ConfigStore.defaultConfig();
        initial.stationName = 'Pre Race Station';
        initial.text = textConfig();
        initial.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        initial.themes = [{ band: sk, prompt: 'rain', enabled: true }];
        await fs.writeFile(configPath, JSON.stringify(initial, null, '\t'));
        let releasePersist = () => { };
        let persistStarted = () => { };
        const started = new Promise((resolve) => { persistStarted = resolve; });
        let blockPersist = false;
        const store = new ConfigStore(configPath, async (config) => {
            if (blockPersist) {
                persistStarted();
                await new Promise((resolve) => { releasePersist = resolve; });
            }
            await fs.writeFile(configPath, JSON.stringify(config, null, '\t'));
        });
        await store.load();
        const deps = makeMockDeps();
        deps.configStore = store;
        const app = Routes.createApp(deps);
        blockPersist = true;
        const settingsRequest = Promise.resolve(app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'Race Station' }) }));
        await started;
        const themesRequest = Promise.resolve(app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: sk, prompt: 'storm', enabled: true }] }) }));
        blockPersist = false;
        releasePersist();
        t.is((await settingsRequest).status, 200);
        t.is((await themesRequest).status, 200);
        t.is(store.config.stationName, 'Race Station');
        t.is(store.config.themes.length, 1);
        t.is(store.config.themes[0].prompt, 'storm');
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDisk.stationName, 'Race Station');
        t.is(onDisk.themes[0].prompt, 'storm');
        const configResponse = await app.request('/api/config');
        const configBody = await configResponse.json();
        t.is(configBody.stationName, 'Race Station');
        t.is(configBody.themes[0].prompt, 'storm');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('a themes save whose band a concurrent bands removal deletes before its transaction ran returns 400 and persists no orphan', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-race-themes-removal-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const sk = testBandId('dark pop', 'en');
        const initial = ConfigStore.defaultConfig();
        initial.text = textConfig();
        initial.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        initial.themes = [{ band: sk, prompt: 'rain', enabled: true }];
        await fs.writeFile(configPath, JSON.stringify(initial, null, '\t'));
        let releasePersist = () => { };
        let persistStarted = () => { };
        const started = new Promise((resolve) => { persistStarted = resolve; });
        let blockPersist = false;
        const store = new ConfigStore(configPath, async (config) => {
            if (blockPersist) {
                persistStarted();
                await new Promise((resolve) => { releasePersist = resolve; });
            }
            await fs.writeFile(configPath, JSON.stringify(config, null, '\t'));
        });
        await store.load();
        const deps = makeMockDeps();
        deps.configStore = store;
        const app = Routes.createApp(deps);
        blockPersist = true;
        const bandsRequest = Promise.resolve(app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [] }) }));
        await started;
        const themesRequest = Promise.resolve(app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: sk, prompt: 'storm', enabled: true }] }) }));
        await new Promise((resolve) => setTimeout(resolve, 0));
        blockPersist = false;
        releasePersist();
        const bandsResponse = await bandsRequest;
        t.is(bandsResponse.status, 200);
        const themesResponse = await themesRequest;
        t.is(themesResponse.status, 400);
        const body = await themesResponse.json();
        t.deepEqual(body.errors, ['themes[0].band references an unknown bandKey']);
        t.is(store.config.bands.length, 0);
        t.is(store.config.themes.length, 0);
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDisk.bands.length, 0);
        t.is(onDisk.themes.length, 0);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('PUT /api/themes saves trimmed themes without a text service and returns their themeKey', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.text = { active: '', services: [] };
    deps.configStore.config.bands.push({ id: secondBand, style: 'synthwave', name: '', description: '' });
    const response = await send(Routes.createApp(deps), 'PUT', '/api/themes', { themes: [
            { band: ` ${firstBand} `, prompt: ' love ', enabled: true, audioDuration: 120, themeKey: 'client' },
            { band: secondBand, prompt: 'love', enabled: false },
            { band: firstBand, prompt: '  ', enabled: true, audioDuration: '' },
            { band: secondBand, enabled: true, audioDuration: 0 }
        ] });
    t.is(response.status, 200);
    const themes = [
        { band: firstBand, prompt: 'love', enabled: true, audioDuration: 120 },
        { band: secondBand, prompt: 'love', enabled: false },
        { band: firstBand, enabled: true },
        { band: secondBand, enabled: true }
    ];
    t.deepEqual(deps.configStore.config.themes, themes);
    const love = Keys.themeKey('love');
    t.deepEqual(await response.json(), { themes: [{ ...themes[0], themeKey: love }, { ...themes[1], themeKey: love }, { ...themes[2], themeKey: 'instrumental' }, { ...themes[3], themeKey: 'instrumental' }] });
});
test('PUT /api/themes reports every problem and saves nothing', async (t) => {
    const theme = { band: firstBand, prompt: 'rain', enabled: true };
    const duration = 'themes[0].audioDuration must be an integer between 10 and 600';
    const rows = [
        [undefined, ['themes must be an array']],
        [[null], ['themes[0] must be an object']],
        [[{ ...theme, band: secondBand }], ['themes[0].band references an unknown bandKey']],
        [[{ prompt: 'rain', enabled: true }], ['themes[0].band references an unknown bandKey']],
        [[{ ...theme, prompt: 123, enabled: 'yes' }], ['themes[0].prompt must be a string or omitted', 'themes[0].enabled must be a boolean']],
        [[{ ...theme, audioDuration: 5 }], [duration]],
        [[{ ...theme, audioDuration: '120' }], [duration]],
        [[theme, { ...theme, prompt: ' RAIN ', audioDuration: 601 }], ['themes[1].audioDuration must be an integer between 10 and 600', 'themes[1] duplicates themes[0]: same band and themeKey']],
        [[{ ...theme, prompt: '   ' }, { band: firstBand, enabled: true }], ['themes[1] duplicates themes[0]: same band and themeKey']]
    ];
    for (const [themes, errors] of rows) {
        const deps = makeMockDeps();
        const before = structuredClone(deps.configStore.config);
        const response = await send(Routes.createApp(deps), 'PUT', '/api/themes', { themes });
        t.is(response.status, 400, JSON.stringify(themes));
        t.deepEqual(await response.json(), { errors }, JSON.stringify(themes));
        t.deepEqual(deps.configStore.config, before);
    }
});
test('PUT /api/settings saves scalar settings without touching bands/themes', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.bands = [{ id: sk, style: 'dark pop', name: 'Band1', description: '', language: 'en' }];
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'New Station', listen: { host: '0.0.0.0', port: 9000 }, audio: { url: 'http://localhost:8001', apiKey: 'k', api: 'acestep' }, text: textConfig({ apiKey: 't' }), generation: { audioDuration: 120, inferenceSteps: 10, quality: 5, lookahead: 2 } }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.is(body.stationName, 'New Station');
    t.is(body.listen.port, 9000);
    t.is(body.generation.audioDuration, 120);
    t.is(body.generation.quality, 5);
    t.is(deps.configStore.config.bands.length, 1);
    t.is(deps.configStore.config.bands[0].style, 'dark pop');
    t.is(deps.configStore.config.themes.length, 1);
    t.is(deps.configStore.config.themes[0].band, sk);
});
test('PUT /api/settings keeps bands and themes to their own routes', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    for (const body of [{ stationName: 'X', bands: [] }, { stationName: 'Y', themes: [] }]) {
        const response = await putSettings(app, body);
        t.is(response.status, 400);
        t.deepEqual(await response.json(), { error: 'Settings must not contain bands or themes' });
    }
});
test('PUT /api/settings unsets quality on an empty string', async (t) => {
    const deps = makeMockDeps();
    const response = await putSettings(Routes.createApp(deps), { generation: { quality: '' } });
    t.is(response.status, 200);
    t.false('quality' in deps.configStore.config.generation);
    t.is(deps.configStore.config.generation.audioDuration, 180);
});
test('PUT /api/settings sets and clears streamListen', async (t) => {
    const deps = makeMockDeps();
    const app = Routes.createApp(deps);
    t.is((await putSettings(app, { streamListen: { host: '0.0.0.0', port: 9000 } })).status, 200);
    t.is((await putSettings(app, { streamListen: { port: 9001 } })).status, 200);
    t.deepEqual(deps.configStore.config.streamListen, { host: '0.0.0.0', port: 9001 });
    t.is((await putSettings(app, { streamListen: null })).status, 200);
    t.false('streamListen' in deps.configStore.config);
});
test.serial('PUT /api/settings without a text key leaves the shared LLM client untouched', async (t) => {
    clearShared();
    const response = await putSettings(Routes.createApp(makeMockDeps()), { stationName: 'Other Station' });
    t.is(response.status, 200);
    t.is(Shared.instance.llm, undefined);
});
test('PUT /api/settings saves other sections while the service in use has an empty model', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.text = textConfig({ model: '' });
    const response = await putSettings(Routes.createApp(deps), { generation: { audioDuration: 120 } });
    t.is(response.status, 200);
    t.is(deps.configStore.config.generation.audioDuration, 120);
});
test('POST /api/text/models trims the url, strips trailing slashes, and lists models', async (t) => {
    const deps = makeMockDeps();
    let capturedUrl = '';
    deps.fetchImpl = async (input) => {
        capturedUrl = String(input);
        return new Response(JSON.stringify({ data: [{ id: 'gamma' }, { id: 'alpha' }, { id: 'beta' }, { id: 'alpha' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: '  http://localhost:8080/api/v1///  ' }) });
    t.is(response.status, 200);
    const body = await response.json();
    t.deepEqual(body, { models: [{ id: 'alpha' }, { id: 'beta' }, { id: 'gamma' }] });
    t.is(capturedUrl, 'http://localhost:8080/api/v1/models');
});
test('POST /api/text/models sends a Bearer header only when apiKey is nonempty', async (t) => {
    const deps = makeMockDeps();
    const captured = [];
    deps.fetchImpl = async (_input, init) => {
        const headers = {};
        new Headers(init?.headers).forEach((value, key) => {
            headers[key] = value;
        });
        captured.push(headers);
        return new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x', apiKey: 'sekret' }) });
    await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x', apiKey: '' }) });
    t.is(captured[0].authorization, 'Bearer sekret');
    t.false('authorization' in captured[1]);
});
test('POST /api/text/models uses a bounded abort signal', async (t) => {
    const deps = makeMockDeps();
    let capturedSignal;
    deps.fetchImpl = async (_input, init) => {
        capturedSignal = init?.signal;
        return new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x' }) });
    t.true(capturedSignal instanceof AbortSignal);
});
test('POST /api/text/models rejects a bad scheme', async (t) => {
    const deps = makeMockDeps();
    let fetchCalled = false;
    deps.fetchImpl = async () => { fetchCalled = true; return new Response('{}', { status: 200 }); };
    const app = Routes.createApp(deps);
    for (const url of ['ftp://example.com', 'not a url', 'localhost:8080', '']) {
        const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url }) });
        t.is(response.status, 400);
        const body = await response.json();
        t.is(body.error, 'Invalid text endpoint URL');
    }
    t.false(fetchCalled);
});
test('POST /api/text/models returns 502 on non-2xx provider response', async (t) => {
    const deps = makeMockDeps();
    deps.fetchImpl = async () => new Response('denied', { status: 403 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x', apiKey: 'sekret' }) });
    t.is(response.status, 502);
    const body = await response.json();
    t.is(body.error, 'Model discovery failed');
    t.false(JSON.stringify(body).includes('sekret'));
});
test('POST /api/text/models returns 502 on network failure', async (t) => {
    const deps = makeMockDeps();
    deps.fetchImpl = async () => {
        throw new TypeError('fetch failed');
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x' }) });
    t.is(response.status, 502);
});
test('POST /api/text/models returns 502 on malformed provider body', async (t) => {
    const deps = makeMockDeps();
    deps.fetchImpl = async () => new Response('not json', { status: 200 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x' }) });
    t.is(response.status, 502);
    const body = await response.json();
    t.is(body.error, 'Model discovery failed');
});
test('POST /api/text/models returns 502 when data is not an array', async (t) => {
    const deps = makeMockDeps();
    deps.fetchImpl = async () => new Response(JSON.stringify({ data: { id: 'a' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x' }) });
    t.is(response.status, 502);
});
test('POST /api/text/models returns 504 on timeout', async (t) => {
    const deps = makeMockDeps();
    deps.fetchImpl = async () => {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://x' }) });
    t.is(response.status, 504);
    const body = await response.json();
    t.is(body.error, 'Model discovery timed out');
});
test('POST /api/text/models never mutates the config', async (t) => {
    const deps = makeMockDeps();
    const original = structuredClone(deps.configStore.config.text);
    let saveAttempted = false;
    deps.configStore.transact = async (patch) => { saveAttempted = true; return patch(deps.configStore.config); };
    deps.fetchImpl = async () => new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const app = Routes.createApp(deps);
    await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://other', apiKey: 'x' }) });
    t.deepEqual(deps.configStore.config.text, original);
    t.false(saveAttempted);
});
test('POST /api/text/models resolves models from a root base URL', async (t) => {
    const deps = makeMockDeps();
    let capturedUrl = '';
    deps.fetchImpl = async (input) => {
        capturedUrl = String(input);
        return new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://host' }) });
    t.is(response.status, 200);
    t.is(capturedUrl, 'http://host/models');
});
test('POST /api/text/models normalizes a versioned base with or without trailing slashes', async (t) => {
    const deps = makeMockDeps();
    const captured = [];
    deps.fetchImpl = async (input) => {
        captured.push(String(input));
        return new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    for (const url of ['http://host/v1', 'http://host/v1/', 'http://host/v1///']) {
        await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url }) });
    }
    t.deepEqual(captured, ['http://host/v1/models', 'http://host/v1/models', 'http://host/v1/models']);
});
test('POST /api/text/models rejects userinfo, query, and fragment URLs without fetching', async (t) => {
    const deps = makeMockDeps();
    let fetchCalled = false;
    deps.fetchImpl = async () => { fetchCalled = true; return new Response('{}', { status: 200 }); };
    const app = Routes.createApp(deps);
    for (const url of ['http://user:pass@host/v1', 'http://user@host/v1', 'http://host/v1?key=secret', 'http://host/v1#frag']) {
        const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url }) });
        t.is(response.status, 400);
        const body = await response.json();
        t.is(body.error, 'Invalid text endpoint URL');
    }
    t.false(fetchCalled);
});
test('POST /api/text/models returns 504 when the upstream never responds before the timeout', async (t) => {
    const deps = makeMockDeps();
    deps.discoveryTimeoutMs = 20;
    deps.fetchImpl = async (_input, init) => {
        return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init?.signal?.reason));
        });
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://host' }) });
    t.is(response.status, 504);
    const body = await response.json();
    t.is(body.error, 'Model discovery timed out');
});
test('POST /api/text/models returns 504 when the response body never completes during JSON parsing', async (t) => {
    const deps = makeMockDeps();
    deps.discoveryTimeoutMs = 20;
    deps.fetchImpl = async () => {
        return new Response(new ReadableStream({ start(_controller) { } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://host' }) });
    t.is(response.status, 504);
    const body = await response.json();
    t.is(body.error, 'Model discovery timed out');
});
test('POST /api/text/models aborts the upstream fetch when the caller disconnects', async (t) => {
    const deps = makeMockDeps();
    deps.discoveryTimeoutMs = 2000;
    const captured = {};
    let fetchStarted = () => { };
    const started = new Promise((resolve) => { fetchStarted = resolve; });
    deps.fetchImpl = async (_input, init) => {
        captured.signal = init?.signal ?? undefined;
        fetchStarted();
        return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init?.signal?.reason));
        });
    };
    const app = Routes.createApp(deps);
    const caller = new AbortController();
    const requestPromise = app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://host', apiKey: 'sekret' }), signal: caller.signal });
    await started;
    caller.abort();
    const response = await requestPromise;
    t.true(captured.signal?.aborted);
    t.is(response.status, 502);
});
test.serial('POST /api/text/models never logs the api key or raw upstream data', async (t) => {
    const deps = makeMockDeps();
    deps.fetchImpl = async () => new Response('{"error":"denied","secret":"leak"}', { status: 403 });
    const capturedLogs = [];
    const originalLog = console.log;
    console.log = (...args) => {
        capturedLogs.push(args.map((a) => String(a)).join(' '));
    };
    try {
        const app = Routes.createApp(deps);
        await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://host', apiKey: 'sekret' }) });
        t.true(0 < capturedLogs.length);
        for (const line of capturedLogs) {
            t.false(line.includes('sekret'));
            t.false(line.includes('leak'));
        }
    }
    finally {
        console.log = originalLog;
    }
});
test.serial('model discovery logs never include the endpoint path', async (t) => {
    const deps = makeMockDeps();
    const pathToken = 'tenant-7f3a-secret';
    deps.fetchImpl = async () => new Response('{"error":"denied"}', { status: 403 });
    const capturedLogs = [];
    const originalLog = console.log;
    console.log = (...args) => {
        capturedLogs.push(args.map((a) => String(a)).join(' '));
    };
    try {
        const app = Routes.createApp(deps);
        const response = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: `http://host/${pathToken}/v1`, apiKey: 'sekret' }) });
        t.is(response.status, 502);
        t.true(0 < capturedLogs.length);
        for (const line of capturedLogs) {
            t.false(line.includes(pathToken), `log line must not contain the endpoint path: ${line}`);
            t.false(line.includes('sekret'));
        }
        t.true(capturedLogs.some((line) => line.includes('model discovery failed') && line.includes('403')));
    }
    finally {
        console.log = originalLog;
    }
});
test('POST /api/text/models aborts during body parsing when the caller disconnects', async (t) => {
    const deps = makeMockDeps();
    deps.discoveryTimeoutMs = 100000;
    const captured = {};
    deps.fetchImpl = async (_input, init) => {
        captured.signal = init?.signal ?? undefined;
        return new Response(new ReadableStream({ start(_controller) { } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const app = Routes.createApp(deps);
    const caller = new AbortController();
    const requestPromise = app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: 'http://host/tenant-x/v1', apiKey: 'sekret' }), signal: caller.signal });
    await new Promise((resolve) => setTimeout(resolve, 30));
    caller.abort();
    const response = await Promise.race([
        requestPromise,
        new Promise((_resolve, reject) => {
            setTimeout(() => reject(new Error('request did not settle after caller abort')), 2000);
        })
    ]);
    t.true(captured.signal?.aborted);
    t.is(response.status, 502);
    const body = await response.json();
    t.is(body.error, 'Model discovery failed');
    t.false(JSON.stringify(body).includes('sekret'));
    t.false(JSON.stringify(body).includes('tenant-x'));
});
test('GET /style.css replaces transition all and removes obsolete comment selectors', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    t.true(css.includes('transition: background-color 0.3s ease;'));
    t.false(css.includes('transition: all'));
    t.false(css.includes('data-field="comment"'));
});
test('GET /style.css disables loader spin under reduced motion', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const reducedStart = css.indexOf('@media ( prefers-reduced-motion: reduce )');
    const reducedEnd = css.indexOf('@media ( max-width: 720px )');
    t.true(-1 !== reducedStart && -1 !== reducedEnd);
    const reducedBlock = css.slice(reducedStart, reducedEnd);
    t.true(reducedBlock.includes('.spinner {'));
    t.true(reducedBlock.includes('animation: none;'));
});
test('GET /style.css styles the status strip as a bordered chip with mock tokens, no hairlines, and a content-aligned console rail', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    for (const token of [
        '--bg: #14100b;',
        '--panel: #1c1610;',
        '--panel-active: #2a2013;',
        '--line: #33291c;',
        '--input-bg: #14100b;',
        '--ink: #d8c9b4;',
        '--ink-bright: #e8d9c2;',
        '--muted: #8f7d66;',
        '--faint: #6f5f4c;',
        '--amber: #e8a33d;',
        '--red: #ff5c5c;'
    ]) {
        t.true(css.includes(token), `${token} must be defined in :root`);
    }
    for (const oldValue of ['#15171c', '#1d2026', '#33363d', '#ffb000', '#ff3b30']) {
        t.false(css.includes(oldValue), `the superseded value ${oldValue} must be gone`);
    }
    const stripStart = css.indexOf('.status-strip {');
    t.true(-1 !== stripStart);
    const stripBlock = css.slice(stripStart, css.indexOf('}', stripStart));
    t.true(stripBlock.includes('display: flex') && stripBlock.includes('flex-wrap: wrap') && stripBlock.includes('align-items: center'), 'the strip must stay a wrapping flex row');
    t.true(stripBlock.includes('gap: 5px 10px'), 'the strip must gap segments like the mock');
    t.true(stripBlock.includes('background: var(--panel)'), 'the strip must be a panel chip');
    t.true(stripBlock.includes('border: 1px solid var(--line)'), 'the strip must carry a full chip border');
    t.true(stripBlock.includes('border-radius: 4px'), 'the strip must have the mock chip radius');
    t.true(stripBlock.includes('padding: 5px 10px'), 'the strip must use the mock chip padding');
    t.false(stripBlock.includes('min-height: 48px'), 'the compact chip must not force a 48px rail height');
    t.false(stripBlock.includes('border-bottom'), 'the chip must not close with a hairline');
    t.false(css.includes('.status-strip > div + div'), 'status segments must not be separated by dividers');
    const headerStart = css.indexOf('.console-header {');
    t.true(-1 !== headerStart);
    const headerBlock = css.slice(headerStart, css.indexOf('}', headerStart));
    t.true(headerBlock.includes('position: sticky') && headerBlock.includes('top: 0'), 'the console header must be sticky');
    t.true(headerBlock.includes('background: var(--bg)'), 'the sticky header must paint the page background');
    const railStart = css.indexOf('.console-rail {');
    t.true(-1 !== railStart);
    const railBlock = css.slice(railStart, css.indexOf('}', railStart));
    t.true(railBlock.includes('max-width: 1200px') && railBlock.includes('margin: 0 auto'), 'the rail must align with the centered content width');
    t.true(railBlock.includes('padding: 1rem 1rem 0'), 'the rail must add the same 1rem side padding as .content');
    t.false(css.includes('.status-rail'), 'the superseded status-rail positioning must be gone');
    const mobileStart = css.indexOf('@media ( max-width: 720px )');
    t.true(-1 !== mobileStart);
    const mobileBlock = css.slice(mobileStart);
    t.true(mobileBlock.includes('row-gap'), 'small screens must gap wrapped strip rows');
    t.true(mobileBlock.includes('flex: 1 1 auto'), 'small screens must stretch tabs full-width');
});
test('GET /style.css removes generic outline none and provides a focus-visible ring', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const tabFocusStart = css.indexOf('.tab-bar button:focus-visible');
    t.true(-1 !== tabFocusStart);
    const tabFocusBlock = css.slice(tabFocusStart, css.indexOf('}', tabFocusStart));
    t.false(tabFocusBlock.includes('outline: none'), 'tab focus must not suppress the outline');
    const inputFocusStart = css.indexOf('.pure-dark .pure-form input:focus-visible');
    t.true(-1 !== inputFocusStart);
    const inputFocusBlock = css.slice(inputFocusStart, css.indexOf('}', inputFocusStart));
    t.false(inputFocusBlock.includes('outline: none'), 'input focus must not suppress the outline');
    const focusVisibleStart = css.indexOf(':focus-visible {');
    t.true(-1 !== focusVisibleStart);
    const focusVisibleBlock = css.slice(focusVisibleStart, css.indexOf('}', focusVisibleStart));
    t.true(focusVisibleBlock.includes('outline:'));
    t.true(focusVisibleBlock.includes('outline-offset: 2px'));
    const darkFocusVisibleStart = css.indexOf('.pure-dark :focus-visible {');
    t.true(-1 !== darkFocusVisibleStart, '.pure-dark :focus-visible must exist to out-specify the purecss outline reset');
    const darkFocusVisibleBlock = css.slice(darkFocusVisibleStart, css.indexOf('}', darkFocusVisibleStart));
    t.true(darkFocusVisibleBlock.includes('outline: 2px solid var(--ink)'));
    t.true(darkFocusVisibleBlock.includes('outline-offset: 2px'));
});
test('GET /style.css switch is a physical 40px control with a centered pill, no negative expansion, and reduced-motion knob stop', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const block = (selector) => {
        const start = css.indexOf(selector + ' {');
        t.true(-1 !== start, `${selector} block must exist`);
        return css.slice(start, css.indexOf('}', start));
    };
    const prop = (cssBlock, name) => {
        const match = cssBlock.match(new RegExp(`${name}:\\s*([\\d.]+)rem`));
        t.truthy(match, `${name} must be declared in rem in: ${cssBlock}`);
        return 16 * parseFloat(match[1]);
    };
    const switchBlock = block('.switch');
    const beforeBlock = block('.switch::before');
    const knobBlock = block('.switch .knob');
    const onKnobBlock = block('.switch.on .knob');
    t.true(40 <= prop(switchBlock, 'width'), 'switch width must be >= 40px');
    t.true(40 <= prop(switchBlock, 'height'), 'switch height must be >= 40px');
    t.true(switchBlock.includes('flex: 0 0 auto'), 'switch must resist flex shrink');
    t.false(switchBlock.includes('inset'), 'switch must not use inset');
    t.false(beforeBlock.includes('inset'), 'switch::before must not use inset');
    t.false(/:\s*-[\d.]/.test(switchBlock), 'switch must not use negative values');
    t.false(/:\s*-[\d.]/.test(beforeBlock), 'switch::before must not use negative values');
    t.true(beforeBlock.includes("content: ''"));
    const pillWidth = prop(beforeBlock, 'width');
    const pillHeight = prop(beforeBlock, 'height');
    const pillLeft = prop(beforeBlock, 'left');
    const pillTop = prop(beforeBlock, 'top');
    t.true(pillWidth <= 40 && pillHeight <= 40, 'pill must fit inside the 40px control');
    t.is(pillLeft, (40 - pillWidth) / 2, 'pill must be horizontally centered');
    t.is(pillTop, (40 - pillHeight) / 2, 'pill must be vertically centered');
    t.true((40 - pillWidth) / 2 <= 8, 'pill side extension must fit the 0.5rem gap next to neighbours');
    const knobWidth = prop(knobBlock, 'width');
    const knobHeight = prop(knobBlock, 'height');
    t.true(0 < knobWidth && 0 < knobHeight);
    t.is(pillLeft + 2, prop(knobBlock, 'left'), 'knob must sit 2px inside the pill');
    const travelMatch = onKnobBlock.match(/translateX\(([\d.]+)rem\)/);
    t.truthy(travelMatch, '.switch.on .knob must translate the knob');
    const travel = 16 * parseFloat(travelMatch[1]);
    t.is(travel, pillWidth - knobWidth - 4, 'knob travel must keep 2px insets on both sides');
    t.true(css.includes('.switch:active::before {'), 'pressed state must style the pill');
    const reducedStart = css.indexOf('@media ( prefers-reduced-motion: reduce )');
    const reducedEnd = css.indexOf('@media ( max-width: 720px )');
    t.true(-1 !== reducedStart && -1 !== reducedEnd);
    const reducedBlock = css.slice(reducedStart, reducedEnd);
    t.true(reducedBlock.includes('.switch .knob {'));
    t.true(reducedBlock.includes('transition: none;'));
});
test.serial('band LLM failure logs no description, language, or error values', async (t) => {
    const deps = makeMockDeps();
    const secretDescription = 'distinct-description-secret';
    const secretError = 'distinct-error-secret';
    deps.llm = () => ({
        style: async () => {
            throw new Error(secretError);
        },
        bandName: async () => 'never'
    });
    const capturedLogs = [];
    const originalLog = console.log;
    console.log = (...args) => {
        capturedLogs.push(args.map((a) => String(a)).join(' '));
    };
    try {
        const app = Routes.createApp(deps);
        const response = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ description: secretDescription, language: 'fr' }] }) });
        t.is(response.status, 500);
        const body = await response.json();
        t.is(body.error, 'Band generation failed');
        t.false(JSON.stringify(body).includes(secretDescription));
        t.false(JSON.stringify(body).includes(secretError));
        t.true(0 < capturedLogs.length);
        for (const line of capturedLogs) {
            t.false(line.includes(secretDescription), `log line must not contain the description: ${line}`);
            t.false(line.includes(secretError), `log line must not contain the error: ${line}`);
        }
        t.true(capturedLogs.some((line) => line.includes('LLM generation failed')));
    }
    finally {
        console.log = originalLog;
    }
});
test.serial('unhandled route failures return a generic 500 and leak no error values to logs, console.error, or the response', async (t) => {
    const deps = makeMockDeps();
    const secret = 'distinct-unhandled-route-secret';
    deps.configStore.transact = async () => {
        throw new Error(secret);
    };
    const capturedLogs = [];
    const capturedErrors = [];
    const originalLog = console.log;
    const originalError = console.error;
    console.log = (...args) => {
        capturedLogs.push(args.map((a) => String(a)).join(' '));
    };
    console.error = (...args) => {
        capturedErrors.push(args.map((a) => String(a)).join(' '));
    };
    try {
        const app = Routes.createApp(deps);
        const response = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'New Station' }) });
        t.is(response.status, 500);
        const body = await response.json();
        t.is(body.error, 'Internal server error');
        t.false(JSON.stringify(body).includes(secret));
        for (const line of capturedLogs) {
            t.false(line.includes(secret), `log line must not leak the error value: ${line}`);
            t.false(line.includes('New Station'), `log line must not leak request values: ${line}`);
        }
        for (const line of capturedErrors) {
            t.false(line.includes(secret), `console.error must not leak the error value: ${line}`);
        }
        t.true(capturedLogs.some((line) => line.includes('unhandled request failure')), 'the fixed category must be logged');
    }
    finally {
        console.log = originalLog;
        console.error = originalError;
    }
});
test('explicit HTTPException keeps its exact status and body while raw save errors stay sanitized generic 500', async (t) => {
    const deps = makeMockDeps();
    const secret = 'distinct-http-exception-secret';
    deps.configStore.transact = async () => {
        throw new Error(secret);
    };
    const app = Routes.createApp(deps);
    app.get('/boom', (_c) => {
        throw new HTTPException(418, { res: new Response('short and stout', { status: 418, headers: { 'Content-Type': 'text/plain' } }) });
    });
    const teapot = await app.request('/boom');
    t.is(teapot.status, 418);
    t.is(await teapot.text(), 'short and stout');
    const raw = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: 'New Station' }) });
    t.is(raw.status, 500);
    const body = await raw.json();
    t.is(body.error, 'Internal server error');
    t.false(JSON.stringify(body).includes(secret));
    const streamApp = Routes.createStreamApp(makeMockDeps());
    streamApp.get('/boom', (_c) => {
        throw new HTTPException(418, { res: new Response('short and stout', { status: 418, headers: { 'Content-Type': 'text/plain' } }) });
    });
    const streamTeapot = await streamApp.request('/boom');
    t.is(streamTeapot.status, 418);
    t.is(await streamTeapot.text(), 'short and stout');
});
test.serial('band/theme/settings/model validation never reflects submitted values in responses or logs', async (t) => {
    const deps = makeMockDeps();
    const uniqueBandKey = 'sentinel-band-key-' + Keys.newId();
    const uniqueThemeBand = 'sentinel-theme-band-' + Keys.newId();
    const uniqueUrl = 'sentinel-url-' + Keys.newId();
    const capturedLogs = [];
    const originalLog = console.log;
    console.log = (...args) => {
        capturedLogs.push(args.map((a) => String(a)).join(' '));
    };
    try {
        const app = Routes.createApp(deps);
        const bandsResponse = await app.request('/api/bands', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bands: [{ bandKey: uniqueBandKey, description: 'x', language: 'en' }] }) });
        t.is(bandsResponse.status, 400);
        t.false(JSON.stringify(await bandsResponse.json()).includes(uniqueBandKey), 'bands validation response must not reflect the submitted bandKey');
        const themesResponse = await app.request('/api/themes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ themes: [{ band: uniqueThemeBand, prompt: 'x', enabled: true }] }) });
        t.is(themesResponse.status, 400);
        t.false(JSON.stringify(await themesResponse.json()).includes(uniqueThemeBand), 'themes validation response must not reflect the submitted band value');
        const settingsResponse = await app.request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stationName: { uniqueUrl } }) });
        t.is(settingsResponse.status, 400);
        t.false(JSON.stringify(await settingsResponse.json()).includes(uniqueUrl), 'settings validation response must not reflect submitted values');
        const modelsResponse = await app.request('/api/text/models', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'openai', url: uniqueUrl }) });
        t.is(modelsResponse.status, 400);
        t.false(JSON.stringify(await modelsResponse.json()).includes(uniqueUrl), 'models validation response must not reflect the submitted URL');
        for (const line of capturedLogs) {
            t.false(line.includes(uniqueBandKey), `log must not contain the submitted bandKey: ${line}`);
            t.false(line.includes(uniqueThemeBand), `log must not contain the submitted band value: ${line}`);
            t.false(line.includes(uniqueUrl), `log must not contain the submitted URL: ${line}`);
        }
    }
    finally {
        console.log = originalLog;
    }
});
test('GET /style.css enforces 40px minimum hit targets on tab and pure buttons', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const tabStart = css.indexOf('.tab-bar button {');
    t.true(-1 !== tabStart);
    const tabBlock = css.slice(tabStart, css.indexOf('}', tabStart));
    t.true(tabBlock.includes('min-width: 40px'), `tab button min-width must be 40px, got: ${tabBlock}`);
    t.true(tabBlock.includes('min-height: 40px'), `tab button min-height must be 40px, got: ${tabBlock}`);
    const btnStart = css.indexOf('.pure-dark .pure-button {');
    t.true(-1 !== btnStart);
    const btnBlock = css.slice(btnStart, css.indexOf('}', btnStart));
    t.true(btnBlock.includes('min-width: 40px'), `pure button min-width must be 40px, got: ${btnBlock}`);
    t.true(btnBlock.includes('min-height: 40px'), `pure button min-height must be 40px, got: ${btnBlock}`);
    const mediaStart = css.indexOf('@media ( max-width: 720px )');
    t.true(-1 !== mediaStart);
    const mediaBlock = css.slice(mediaStart);
    t.true(mediaBlock.includes('min-height: 40px'), 'compact tab buttons must keep min-height: 40px');
    t.true(mediaBlock.includes('min-width: 40px'), 'compact tab buttons must keep min-width: 40px');
});
test('GET /style.css styles the tab rail as a chip with muted tabs and a distinct amber active state', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const barStart = css.indexOf('.tab-bar {');
    t.true(-1 !== barStart);
    const barBlock = css.slice(barStart, css.indexOf('}', barStart));
    t.true(barBlock.includes('display: flex') && barBlock.includes('flex-wrap: wrap'), 'the tab rail must stay a wrapping flex row');
    t.true(barBlock.includes('gap: 2px'), 'the rail must gap tabs like the mock');
    t.true(barBlock.includes('margin-top: 6px'), 'the rail must sit directly beneath the strip');
    t.true(barBlock.includes('background: var(--panel)'), 'the rail must be a panel chip');
    t.true(barBlock.includes('border: 1px solid var(--line)'), 'the rail must carry a full chip border');
    t.true(barBlock.includes('border-radius: 4px') && barBlock.includes('padding: 3px'), 'the rail must use the mock chip radius and padding');
    t.false(barBlock.includes('border-bottom'), 'the chip must not close with a hairline');
    const tabStart = css.indexOf('.tab-bar button {');
    t.true(-1 !== tabStart);
    const tabBlock = css.slice(tabStart, css.indexOf('}', tabStart));
    t.true(tabBlock.includes('background: transparent') && tabBlock.includes('border: none'), 'inactive tabs must be flat');
    t.true(tabBlock.includes('border-radius: 3px') && tabBlock.includes('padding: 6px 12px'), 'inactive tabs must use the mock tab geometry');
    t.true(tabBlock.includes('color: var(--muted)') && tabBlock.includes('letter-spacing: 0.06em') && tabBlock.includes('text-transform: uppercase'), 'inactive tabs must read as muted uppercase labels');
    const hoverStart = css.indexOf('.tab-bar button:hover');
    t.true(-1 !== hoverStart);
    const hoverBlock = css.slice(hoverStart, css.indexOf('}', hoverStart));
    t.true(hoverBlock.includes('color: var(--ink-bright)'), 'inactive hover must brighten the tab text');
    t.false(hoverBlock.includes('background'), 'inactive hover must not paint a background');
    t.false(hoverBlock.includes('box-shadow'), 'inactive hover must not mimic the active underline');
    t.false(hoverBlock.includes('var(--amber)'), 'inactive hover must not read as active');
    const activeStart = css.indexOf('.tab-bar button[aria-selected="true"] {');
    t.true(-1 !== activeStart);
    const activeBlock = css.slice(activeStart, css.indexOf('}', activeStart));
    t.true(activeBlock.includes('color: var(--amber)'), 'the active tab must be amber');
    t.true(activeBlock.includes('background: var(--panel-active)'), 'the active tab must sit on the active chip surface');
    t.true(activeBlock.includes('box-shadow: inset 0 -2px 0 var(--amber)'), 'the active tab must carry an amber underline');
});
test('GET /style.css styles the LIVE badge as a red dot with an opacity pulse and a muted OFF AIR state', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const lampStart = css.indexOf('.status-strip .lamp {');
    t.true(-1 !== lampStart);
    const lampBlock = css.slice(lampStart, css.indexOf('}', lampStart));
    t.true(lampBlock.includes('width: 6px') && lampBlock.includes('height: 6px') && lampBlock.includes('border-radius: 50%'), 'the live dot must be 6px round');
    t.true(lampBlock.includes('background: var(--faint)'), 'the off-air dot must be dim and static');
    const lampOnStart = css.indexOf('.status-strip .lamp.on {');
    t.true(-1 !== lampOnStart);
    const lampOnBlock = css.slice(lampOnStart, css.indexOf('}', lampOnStart));
    t.true(lampOnBlock.includes('background: var(--red)'), 'the live dot must be red');
    t.true(lampOnBlock.includes('animation: dot-pulse 1.6s infinite'), 'the live dot must pulse at 1.6s');
    t.false(lampOnBlock.includes('box-shadow'), 'the box-shadow glow pulse must be gone');
    const keyframesStart = css.indexOf('@keyframes dot-pulse {');
    t.true(-1 !== keyframesStart);
    const keyframesBlock = css.slice(keyframesStart, css.indexOf('@media', keyframesStart));
    t.true(keyframesBlock.includes('0%, 100% { opacity: 1; }'), 'the pulse must rest at full opacity');
    t.true(keyframesBlock.includes('50% { opacity: 0.2; }'), 'the pulse must dim to 0.2 opacity mid-cycle');
    const airStart = css.indexOf('.status-strip .air-state {');
    t.true(-1 !== airStart);
    const airBlock = css.slice(airStart, css.indexOf('}', airStart));
    t.true(airBlock.includes('color: var(--muted)') && airBlock.includes('font-weight: 700') && airBlock.includes('text-transform: uppercase'), 'the off-air badge must read as muted uppercase text');
    const airOnStart = css.indexOf('.status-strip .air-state.on {');
    t.true(-1 !== airOnStart);
    const airOnBlock = css.slice(airOnStart, css.indexOf('}', airOnStart));
    t.true(airOnBlock.includes('color: var(--red)'), 'the live badge text must be red');
});
test('GET /style.css styles band rows as full-width flex cards and keeps the theme grid', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const bandStart = css.indexOf('.band-card {');
    t.true(-1 !== bandStart);
    const bandBlock = css.slice(bandStart, css.indexOf('}', bandStart));
    t.true(bandBlock.includes('display: flex') && bandBlock.includes('flex-direction: column'), 'band cards must stack their fields full-width');
    t.true(bandBlock.includes('gap: 0.4rem'), 'band cards must gap their fields like theme bodies');
    t.true(bandBlock.includes('background: var(--panel)') && bandBlock.includes('border: 1px solid var(--line)') && bandBlock.includes('border-radius: 4px'), 'band cards must be panel chips');
    t.true(bandBlock.includes('position: relative'), 'band cards must anchor the band-new highlight');
    const bandNewStart = css.indexOf('.band-new {');
    t.true(-1 !== bandNewStart);
    const bandNewBlock = css.slice(bandNewStart, css.indexOf('}', bandNewStart));
    t.true(bandNewBlock.includes('box-shadow: inset 0 0 8px rgba(255,92,92,.35)'), 'new bands must glow with the red hint');
    const themeStart = css.indexOf('.theme-card {');
    t.true(-1 !== themeStart);
    const themeBlock = css.slice(themeStart, css.indexOf('}', themeStart));
    t.true(themeBlock.includes('grid-template-columns: auto 1fr'), 'theme cards must keep the drag-handle grid');
});
test('GET /style.css styles panel titles and removes the dead rules', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const h2Start = css.indexOf('h2 {');
    t.true(-1 !== h2Start);
    const h2Block = css.slice(h2Start, css.indexOf('}', h2Start));
    t.true(h2Block.includes('color: var(--faint)') && h2Block.includes('font-size: 0.7rem') && h2Block.includes('letter-spacing: 0.14em') && h2Block.includes('text-transform: uppercase'), 'h2 must read as a faint uppercase panel title');
    t.true(h2Block.includes('margin-bottom: 6px'), 'the title must sit above its panel content');
    t.false(css.includes('td .spinner'), 'the dead td spinner rule must be gone');
    t.false(css.includes('ul.plays'), 'the dead plays list rule must be gone');
    t.false(css.includes('.pure-dark h2'), 'the old h2 border rule must be gone');
});
test('GET /style.css styles panel bodies, controls, the copy chip, overlay, and spinner with the mock palette', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const sectionStart = css.indexOf('.section-body {');
    t.true(-1 !== sectionStart);
    const sectionBlock = css.slice(sectionStart, css.indexOf('}', sectionStart));
    t.true(sectionBlock.includes('background: var(--panel)') && sectionBlock.includes('border: 1px solid var(--line)') && sectionBlock.includes('border-radius: 4px') && sectionBlock.includes('padding: 8px 10px'), 'section bodies must be panel chips');
    t.true(sectionBlock.includes('position: relative'), 'section bodies must anchor the save overlay');
    const groupStart = css.indexOf('.endpoint-group {');
    t.true(-1 !== groupStart);
    const groupBlock = css.slice(groupStart, css.indexOf('}', groupStart));
    t.true(groupBlock.includes('background: var(--panel)') && groupBlock.includes('border: 1px solid var(--line)') && groupBlock.includes('border-radius: 4px') && groupBlock.includes('padding: 8px 10px'), 'endpoint groups must be panel chips');
    const inputStart = css.indexOf('.pure-dark .pure-form input,');
    t.true(-1 !== inputStart);
    const inputBlock = css.slice(inputStart, css.indexOf('}', inputStart));
    t.true(inputBlock.includes('background-color: var(--input-bg)') && inputBlock.includes('border: 1px solid var(--line)') && inputBlock.includes('border-radius: 3px') && inputBlock.includes('box-shadow: none') && inputBlock.includes('color: var(--ink-bright)'), 'inputs must sit on the input surface');
    const copyStart = css.indexOf('.status-strip .pure-button.copy-chip {');
    t.true(-1 !== copyStart);
    const copyBlock = css.slice(copyStart, css.indexOf('}', copyStart));
    t.true(copyBlock.includes('color: var(--amber)') && copyBlock.includes('border: 1px solid #4a3a26') && copyBlock.includes('border-radius: 3px') && copyBlock.includes('background: transparent'), 'COPY must be an amber chip button');
    const overlayStart = css.indexOf('.save-overlay {');
    t.true(-1 !== overlayStart);
    const overlayBlock = css.slice(overlayStart, css.indexOf('}', overlayStart));
    t.true(overlayBlock.includes('rgba( 20, 16, 11, 0.6 )'), 'the overlay must dim with the page background');
    const spinnerStart = css.indexOf('.spinner {');
    t.true(-1 !== spinnerStart);
    const spinnerBlock = css.slice(spinnerStart, css.indexOf('}', spinnerStart));
    t.true(spinnerBlock.includes('border: 2px solid var(--line)') && spinnerBlock.includes('border-top-color: var(--amber)'), 'the spinner must spin amber on the line track');
    const switchBeforeStart = css.indexOf('.switch::before {');
    t.true(-1 !== switchBeforeStart);
    const switchBeforeBlock = css.slice(switchBeforeStart, css.indexOf('}', switchBeforeStart));
    t.true(switchBeforeBlock.includes('background: var(--line)'), 'the switch track must be the line color');
    const switchOnStart = css.indexOf('.switch.on::before {');
    t.true(-1 !== switchOnStart);
    const switchOnBlock = css.slice(switchOnStart, css.indexOf('}', switchOnStart));
    t.true(switchOnBlock.includes('background: var(--amber)'), 'the on switch track must be amber');
    const knobStart = css.indexOf('.switch .knob {');
    t.true(-1 !== knobStart);
    const knobBlock = css.slice(knobStart, css.indexOf('}', knobStart));
    t.true(knobBlock.includes('background: var(--ink-bright)'), 'the switch knob must be bright ink');
});
test('GET /style.css grids config form fields two-up with full-width spans and a 720px single-column fallback', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const gridColumns = 'grid-template-columns: repeat( 2, minmax( 0, 1fr ) )';
    const groupStart = css.indexOf('.endpoint-group {');
    t.true(-1 !== groupStart);
    const groupBlock = css.slice(groupStart, css.indexOf('}', groupStart));
    t.true(groupBlock.includes('display: grid') && groupBlock.includes(gridColumns), 'endpoint groups must sit fields on two columns');
    const genStart = css.indexOf('#panel-generation .section-body {');
    t.true(-1 !== genStart);
    const genBlock = css.slice(genStart, css.indexOf('}', genStart));
    t.true(genBlock.includes('display: grid') && genBlock.includes(gridColumns), 'the Generation form must sit fields on two columns');
    const streamStart = css.indexOf('#panel-stream .section-body {');
    t.true(-1 !== streamStart);
    const streamBlock = css.slice(streamStart, css.indexOf('}', streamStart));
    t.true(streamBlock.includes('display: grid') && streamBlock.includes(gridColumns), 'the Stream Listener form must sit fields on two columns');
    const rowStart = css.indexOf('.endpoint-model-row {');
    t.true(-1 !== rowStart);
    const rowBlock = css.slice(rowStart, css.indexOf('}', rowStart));
    t.true(rowBlock.includes('grid-column: 1 / -1'), 'the model row group must span both columns');
    const smallStart = css.indexOf('.endpoint-group > small {');
    t.true(-1 !== smallStart);
    const smallBlock = css.slice(smallStart, css.indexOf('}', smallStart));
    t.true(smallBlock.includes('grid-column: 1 / -1'), 'endpoint hints must span both columns');
    const mediaStart = css.indexOf('@media ( max-width: 720px )');
    t.true(-1 !== mediaStart);
    const mediaBlock = css.slice(mediaStart);
    t.true(mediaBlock.includes('grid-template-columns: 1fr'), 'small screens must fall back to one column');
    t.true(mediaBlock.includes('.endpoint-group,') && mediaBlock.includes('#panel-generation .section-body,') && mediaBlock.includes('#panel-stream .section-body'), 'the one-column fallback must cover all three form containers');
});
test('GET /style.css higher-specificity selectors win the cascade against purecss defaults', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    t.true(-1 !== css.indexOf('.status-strip .pure-button.copy-chip {'), 'the copy chip rule must use a selector that beats .pure-dark .pure-button');
    t.false(css.includes('.status-strip .copy-chip {'), 'the old (0,2,0) copy chip selector must be gone');
    t.true(-1 !== css.indexOf('.pure-dark .pure-form input,'), 'the input rule must be scoped to .pure-dark .pure-form');
    t.true(-1 !== css.indexOf('.pure-dark .pure-form textarea,'), 'the textarea rule must be scoped to .pure-dark .pure-form');
    t.true(-1 !== css.indexOf('.pure-dark .pure-form select {'), 'the select rule must be scoped to .pure-dark .pure-form');
    t.true(-1 !== css.indexOf('.pure-dark .pure-form input:focus-visible,'), 'the input focus rule must be scoped to .pure-dark .pure-form');
    t.true(-1 !== css.indexOf('.pure-dark .pure-form textarea:focus-visible,'), 'the textarea focus rule must be scoped to .pure-dark .pure-form');
    t.true(-1 !== css.indexOf('.pure-dark .pure-form select:focus-visible {'), 'the select focus rule must be scoped to .pure-dark .pure-form');
    t.false(css.includes('.pure-dark input,'), 'the old (0,1,1) input rule must be gone');
    t.false(css.includes('.pure-dark input:focus'), 'the old (0,2,1) input focus rule must be gone');
    t.true(-1 !== css.indexOf('.pure-dark :focus-visible {'), 'pure elements must get a focus-visible ring');
});
test('GET /style.css makes the app full-bleed and centers the panel content', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const mainStart = css.indexOf('main {');
    t.true(-1 !== mainStart);
    const mainBlock = css.slice(mainStart, css.indexOf('}', mainStart));
    t.true(mainBlock.includes('max-width: none') && mainBlock.includes('padding: 0'), 'the app main must be full-bleed');
    const contentStart = css.indexOf('.content {');
    t.true(-1 !== contentStart);
    const contentBlock = css.slice(contentStart, css.indexOf('}', contentStart));
    t.true(contentBlock.includes('max-width: 1200px') && contentBlock.includes('margin: 0 auto') && contentBlock.includes('padding: 1rem'), 'panel content must be centered at the readable width');
    const hiddenStart = css.indexOf('.visually-hidden {');
    t.true(-1 !== hiddenStart);
    const hiddenBlock = css.slice(hiddenStart, css.indexOf('}', hiddenStart));
    t.true(hiddenBlock.includes('clip: rect'), 'the heading must be clipped, not removed from the tree');
    t.false(css.includes('.page-heading'), 'the old page-heading rule must be gone');
});
test('POST /api/reset resets all, a band or a series', async (t) => {
    const rows = [
        [{}, ['reset', undefined]],
        [{ band: firstBand }, ['reset', firstBand]],
        [{ band: firstBand, theme: 'rain' }, ['resetSlot', firstBand, Keys.themeKey('rain')]]
    ];
    for (const [body, expected] of rows) {
        const deps = makeMockDeps();
        const calls = [];
        deps.stateStore.reset = async (band) => { calls.push('reset', band); };
        deps.stateStore.resetSlot = async (band, theme) => { calls.push('resetSlot', band, theme); };
        const response = await send(Routes.createApp(deps), 'POST', '/api/reset', body);
        t.is(response.status, 204, JSON.stringify(body));
        t.deepEqual(calls, expected, JSON.stringify(body));
    }
});
test('POST /api/reset rejects other objects and unknown bands', async (t) => {
    const invalid = 'Invalid reset request';
    const rows = [
        [{ theme: 'rain' }, invalid],
        [{ all: true }, invalid],
        [{ band: firstBand, extra: true }, invalid],
        [{ band: firstBand, theme: 'rain', extra: true }, invalid],
        [{ band: 123 }, invalid],
        [{ band: firstBand, theme: 123 }, invalid],
        [{ band: secondBand }, 'Unknown bandKey'],
        [{ band: secondBand, theme: 'rain' }, 'Unknown bandKey']
    ];
    const deps = makeMockDeps();
    const touched = async () => { throw new Error('state must stay untouched'); };
    Object.assign(deps.stateStore, { reset: touched, resetSlot: touched });
    const app = Routes.createApp(deps);
    for (const [body, error] of rows) {
        const response = await send(app, 'POST', '/api/reset', body);
        t.is(response.status, 400, JSON.stringify(body));
        t.deepEqual(await response.json(), { error }, JSON.stringify(body));
    }
});
test('POST /api/next clears the override or sets it to an enabled slot', async (t) => {
    const rows = [
        [{}, ['clear']],
        [{ band: firstBand, theme: 'rain' }, ['set', firstBand, Keys.themeKey('rain')]],
        [{ band: firstBand, theme: '' }, ['set', firstBand, 'instrumental']]
    ];
    for (const [body, expected] of rows) {
        const deps = makeMockDeps();
        deps.configStore.config.themes.push({ band: firstBand, enabled: true });
        const calls = [];
        deps.stateStore.clearNext = async () => { calls.push('clear'); };
        deps.stateStore.setNext = async (band, theme) => { calls.push('set', band, theme); };
        const response = await send(Routes.createApp(deps), 'POST', '/api/next', body);
        t.is(response.status, 204, JSON.stringify(body));
        t.deepEqual(calls, expected, JSON.stringify(body));
    }
});
test('POST /api/next rejects other objects and pairs without an enabled slot', async (t) => {
    const invalid = 'Invalid next request';
    const pair = 'Unknown or disabled band/theme pair';
    const rows = [
        [{ band: 123 }, invalid],
        [{ theme: 'rain' }, invalid],
        [{ band: firstBand }, invalid],
        [{ band: firstBand, theme: 'rain', extra: true }, invalid],
        [{ band: firstBand, theme: 5 }, invalid],
        [{ extra: true }, invalid],
        [{ band: secondBand, theme: 'rain' }, pair],
        [{ band: firstBand, theme: 'sun' }, pair],
        [{ band: firstBand, theme: 'snow' }, pair],
        [{ band: testBandId('orphan'), theme: 'rain' }, pair]
    ];
    const deps = makeMockDeps();
    deps.configStore.config.bands.push({ id: secondBand, style: 'synthwave', name: '', description: '' });
    deps.configStore.config.themes.push({ band: secondBand, prompt: 'sun', enabled: true }, { band: firstBand, prompt: 'snow', enabled: false }, { band: testBandId('orphan'), prompt: 'rain', enabled: true });
    const touched = async () => { throw new Error('state must stay untouched'); };
    Object.assign(deps.stateStore, { setNext: touched, clearNext: touched });
    const app = Routes.createApp(deps);
    for (const [body, error] of rows) {
        const response = await send(app, 'POST', '/api/next', body);
        t.is(response.status, 400, JSON.stringify(body));
        t.deepEqual(await response.json(), { error }, JSON.stringify(body));
    }
});
test('GET /api/status returns 200', async (t) => {
    const app = Routes.createApp(makeMockDeps());
    const response = await app.request('/api/status');
    t.is(response.status, 200);
});
test.serial('GET /api/status includes textApi reflecting the configured llm resolution', async (t) => {
    const deps = makeMockDeps();
    deps.llm = () => ({ resolvedApi: 'chat' });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(body.textApi, 'chat');
});
test.serial('GET /api/status leaves textApi out when no llm is configured', async (t) => {
    const deps = makeMockDeps();
    deps.llm = () => undefined;
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.false('textApi' in body);
});
test('GET /api/status tolerates invalid persisted playCursor and falls back to normal next', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-status-invalidcursor-'));
    try {
        const statePath = path.join(tmpDir, 'state.json');
        await fs.writeFile(statePath, JSON.stringify({ entries: {}, playCursor: { bandKey: 'missing', themeKey: 'x', position: 0.5 } }));
        const store = new StateStore(statePath);
        await store.load();
        const deps = makeMockDeps();
        deps.stateStore = store;
        const app = Routes.createApp(deps);
        const response = await app.request('/api/status');
        t.is(response.status, 200);
        const body = await response.json();
        t.is(body.counts[0].slots[0].next, true);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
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
test('GET /style.css serves the static asset', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
});
test('GET /style.css keeps live top-right and positions ribbon-next bottom-right', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    const ribbonStart = css.indexOf('.ribbon {');
    const ribbonEnd = css.indexOf('}', ribbonStart);
    const ribbonBlock = -1 === ribbonStart ? '' : css.slice(ribbonStart, ribbonEnd);
    const ribbonSpanStart = css.indexOf('.ribbon > span {');
    const ribbonSpanEnd = css.indexOf('}', ribbonSpanStart);
    const ribbonSpanBlock = -1 === ribbonSpanStart ? '' : css.slice(ribbonSpanStart, ribbonSpanEnd);
    const nextStart = css.indexOf('.ribbon-next {');
    const nextEnd = css.indexOf('}', nextStart);
    const nextBlock = -1 === nextStart ? '' : css.slice(nextStart, nextEnd);
    const nextSpanStart = css.lastIndexOf('.ribbon-next > span {');
    const nextSpanEnd = css.indexOf('}', nextSpanStart);
    const nextSpanBlock = -1 === nextSpanStart ? '' : css.slice(nextSpanStart, nextSpanEnd);
    t.true(ribbonBlock.includes('top: -1px'));
    t.true(ribbonBlock.includes('pointer-events: none'));
    t.true(ribbonSpanBlock.includes('rotate( 45deg )'));
    t.true(ribbonSpanBlock.includes('font-size: 0.6875rem'));
    t.true(nextBlock.includes('top: auto'));
    t.true(nextBlock.includes('bottom: -1px'));
    t.true(nextSpanBlock.includes('top: auto'));
    t.true(nextSpanBlock.includes('bottom: 16px'));
    t.true(nextSpanBlock.includes('rotate( -45deg )'));
});
test('GET / serves the generated www/index.html', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/');
    t.is(response.status, 200);
    const body = await response.text();
    t.true(body.includes('<html lang="en"'), 'document language must be English');
    t.true(body.includes('<main id="app" tabindex="-1">'), 'panel mount point must be present and programmatically focusable');
});
test('GET /style.css serves the generated stylesheet', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/style.css');
    t.is(response.status, 200);
    const css = await response.text();
    t.true(css.includes('.status-strip'), 'stylesheet must contain the status strip rules');
});
test('missing static assets return 404 rather than the index fallback', async (t) => {
    const deps = makeMockDeps();
    deps.wwwDir = path.join(process.cwd(), 'www');
    const app = Routes.createApp(deps);
    const response = await app.request('/missing.js');
    t.is(response.status, 404);
});
test('GET /api/status has counts array with bandKey, style, name, slots with enabled field', async (t) => {
    const deps = makeMockDeps();
    const sk1 = testBandId('test1', 'en');
    const sk2 = testBandId('test2', 'en');
    deps.configStore.config.bands = [
        { id: sk1, style: 'test1', name: 'Test Band', description: '', language: 'en' },
        { id: sk2, style: 'test2', name: 'Quiet Band', description: '', language: 'en' }
    ];
    deps.configStore.config.themes = [{ band: sk1, prompt: 'theme1', enabled: true }, { band: sk1, prompt: 'theme2', enabled: false }, { band: sk2, enabled: true }];
    deps.configStore.entryForBandKey = (bKey) => {
        if (bKey === sk1)
            return { id: sk1, style: 'test1', name: 'Test Band', description: '', language: 'en' };
        if (bKey === sk2)
            return { id: sk2, style: 'test2', name: 'Quiet Band', description: '', language: 'en' };
        return undefined;
    };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.true(Array.isArray(body.counts));
    t.is(body.counts.length, 2);
    t.is(body.counts[0].bandKey, sk1);
    t.is(body.counts[0].style, 'test1');
    t.is(body.counts[0].name, 'Test Band');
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
test('GET /api/status marks the default next slot next:true with nextForced:false when no override exists', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }];
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].next, true);
    t.is(body.counts[0].slots[0].nextForced, false);
});
test('GET /api/status marks the override-forced lyrical slot next:true and nextForced:true', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }];
    deps.stateStore.getNext = () => ({ bandKey: sk, themeKey: Keys.themeKey('rain') });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].next, true);
    t.is(body.counts[0].slots[0].nextForced, true);
});
test('GET /api/status marks the override-forced instrumental slot next:true and nextForced:true', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, enabled: true }];
    deps.stateStore.getNext = () => ({ bandKey: sk, themeKey: 'instrumental' });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].name, '[instrumental]');
    t.is(body.counts[0].slots[0].next, true);
    t.is(body.counts[0].slots[0].nextForced, true);
});
test('GET /api/status hides a disabled theme with a stale override (next:false, nextForced:false)', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: false }];
    deps.stateStore.getNext = () => ({ bandKey: sk, themeKey: Keys.themeKey('rain') });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].next, false);
    t.is(body.counts[0].slots[0].nextForced, false);
});
test('GET /api/status falls back to the enabled slot when a stale override targets a disabled theme', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }, { band: sk, prompt: 'disabled', enabled: false }];
    deps.stateStore.getNext = () => ({ bandKey: sk, themeKey: Keys.themeKey('disabled') });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].name, 'rain');
    t.is(body.counts[0].slots[0].next, true);
    t.is(body.counts[0].slots[0].nextForced, false);
    t.is(body.counts[0].slots[1].name, 'disabled');
    t.is(body.counts[0].slots[1].next, false);
    t.is(body.counts[0].slots[1].nextForced, false);
});
test('GET /api/status advances past a disabled live slot to the following enabled slot', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: false }, { band: sk, prompt: 'sun', enabled: true }, { band: sk, prompt: 'moon', enabled: true }];
    deps.broadcaster.current = { prompt: 'dark pop', bandName: '', title: 'Rain', index: 1, bandKey: sk, themeKey: Keys.themeKey('rain'), position: 0 };
    deps.stateStore.getCursor = () => ({ bandKey: sk, themeKey: Keys.themeKey('rain'), position: 0 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].name, 'rain');
    t.is(body.counts[0].slots[0].live, true);
    t.is(body.counts[0].slots[0].next, false);
    t.is(body.counts[0].slots[0].nextForced, false);
    t.is(body.counts[0].slots[1].name, 'sun');
    t.is(body.counts[0].slots[1].live, false);
    t.is(body.counts[0].slots[1].next, true);
    t.is(body.counts[0].slots[1].nextForced, false);
    t.is(body.counts[0].slots[2].name, 'moon');
    t.is(body.counts[0].slots[2].live, false);
    t.is(body.counts[0].slots[2].next, false);
    t.is(body.counts[0].slots[2].nextForced, false);
});
test('GET /api/status marks the enabled slot after a disabled live middle row as next', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'before', enabled: true }, { band: sk, prompt: 'live', enabled: false }, { band: sk, prompt: 'after', enabled: true }];
    deps.broadcaster.current = { prompt: 'dark pop', bandName: '', title: 'Live', index: 1, bandKey: sk, themeKey: Keys.themeKey('live'), position: 0 };
    deps.stateStore.getCursor = () => ({ bandKey: sk, themeKey: Keys.themeKey('live'), position: 1 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].name, 'before');
    t.is(body.counts[0].slots[0].live, false);
    t.is(body.counts[0].slots[0].next, false);
    t.is(body.counts[0].slots[0].nextForced, false);
    t.is(body.counts[0].slots[1].name, 'live');
    t.is(body.counts[0].slots[1].live, true);
    t.is(body.counts[0].slots[1].next, false);
    t.is(body.counts[0].slots[1].nextForced, false);
    t.is(body.counts[0].slots[2].name, 'after');
    t.is(body.counts[0].slots[2].live, false);
    t.is(body.counts[0].slots[2].next, true);
    t.is(body.counts[0].slots[2].nextForced, false);
});
test('GET /api/status marks a sole active live slot as next without forcing', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'rain', enabled: true }];
    deps.broadcaster.current = { prompt: 'dark pop', bandName: '', title: 'Rain', index: 1, bandKey: sk, themeKey: Keys.themeKey('rain'), position: 0 };
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].name, 'rain');
    t.is(body.counts[0].slots[0].live, true);
    t.is(body.counts[0].slots[0].next, true);
    t.is(body.counts[0].slots[0].nextForced, false);
});
test('GET /api/status with no current song advances past a disabled middle cursor row', async (t) => {
    const deps = makeMockDeps();
    const sk = testBandId('dark pop', 'en');
    deps.configStore.config.themes = [{ band: sk, prompt: 'before', enabled: true }, { band: sk, prompt: 'live', enabled: false }, { band: sk, prompt: 'after', enabled: true }];
    deps.stateStore.getCursor = () => ({ bandKey: sk, themeKey: Keys.themeKey('live'), position: 1 });
    const app = Routes.createApp(deps);
    const response = await app.request('/api/status');
    const body = await response.json();
    t.is(response.status, 200);
    t.is(body.counts[0].slots[0].name, 'before');
    t.is(body.counts[0].slots[0].next, false);
    t.is(body.counts[0].slots[0].nextForced, false);
    t.is(body.counts[0].slots[2].name, 'after');
    t.is(body.counts[0].slots[2].live, false);
    t.is(body.counts[0].slots[2].next, true);
    t.is(body.counts[0].slots[2].nextForced, false);
});
test.serial('GET /api/status reports the service in use and the ones the daemon turned off', async (t) => {
    clearShared();
    const app = Routes.createApp(makeMockDeps());
    const read = async () => {
        const body = await (await app.request('/api/status')).json();
        return [body.textService, body.textErrors];
    };
    t.deepEqual(await read(), [undefined, []]);
    const failures = [{ service: testBandId('other'), reason: 'Server unreachable' }];
    Shared.applyConfig(memoryStore(textConfig()));
    Object.assign(Shared.instance, { _textErrors: failures });
    try {
        t.deepEqual(await read(), [textServiceId, failures]);
    }
    finally {
        clearShared();
    }
});
test('PUT /api/settings reports every invalid value and saves nothing', async (t) => {
    const rows = [
        [{ stationName: 5, dataDir: 5 }, ['stationName must be a non-empty string', 'dataDir must be a non-empty string']],
        [{ listen: { host: null, port: '80' } }, ['listen.host must be a non-empty string', 'listen.port must be an integer between 1 and 65535']],
        [{ streamListen: { host: 5, port: '9' } }, ['streamListen.host must be a non-empty string', 'streamListen.port must be an integer between 1 and 65535']],
        [{ audio: { url: 5, apiKey: null, api: 'suno' } }, ['audio.url must be a non-empty string', 'audio.apiKey must be a string', 'audio.api must be one of: acestep, acestep.cpp, audio.cpp']],
        [{ generation: { audioDuration: '120', inferenceSteps: 'x', quality: '5', lookahead: true } }, ['generation.audioDuration must be an integer between 10 and 600', 'generation.inferenceSteps must be an integer between 1 and 200', 'generation.quality must be an integer between 0 and 8', 'generation.lookahead must be an integer >= 1']],
        [{ text: { active: textServiceId, services: [submitted({ name: 5, model: 5, reasoningEffort: 5, temperature: '1.5' })] } }, ['text.services[0].name must be a string', 'text.services[0].model must be a string', 'text.services[0].reasoningEffort must be 1 to 32 letters, digits, hyphens or underscores', 'text.services[0].temperature must be a number between 0.75 and 2']]
    ];
    for (const name of ['listen', 'audio', 'generation', 'streamListen']) {
        for (const value of [[], 'x', 5]) {
            rows.push([{ [name]: value }, [`${name} must be an object`]]);
        }
    }
    for (const [body, errors] of rows) {
        const deps = makeMockDeps();
        const before = deps.configStore.config;
        const response = await putSettings(Routes.createApp(deps), body);
        t.is(response.status, 400, JSON.stringify(body));
        t.deepEqual(await response.json(), { errors }, JSON.stringify(body));
        t.is(deps.configStore.config, before);
    }
});
test('PUT /api/settings saves the known members only', async (t) => {
    const deps = makeMockDeps();
    const response = await putSettings(Routes.createApp(deps), { foo: 'bar', listen: { extra: true } });
    t.is(response.status, 200);
    t.false('foo' in deps.configStore.config);
    t.deepEqual(deps.configStore.config.listen, { host: '127.0.0.1', port: 8008 });
});
test('POST /api/totalplays/reset resets whatever the body', async (t) => {
    const deps = makeMockDeps();
    let resets = 0;
    deps.stateStore.resetTotalPlays = async () => { resets++; };
    const app = Routes.createApp(deps);
    const bodies = [undefined, '{}', '{', 'null', '{"a":1}'];
    for (const body of bodies) {
        const response = await app.request('/api/totalplays/reset', { method: 'POST', headers: jsonHeaders, body });
        t.is(response.status, 204, String(body));
    }
    t.is(resets, bodies.length);
});
test('POST /api/text routes validate type, then address, then model, without fetching', async (t) => {
    const deps = makeMockDeps();
    let fetchCalled = false;
    deps.fetchImpl = async () => { fetchCalled = true; return new Response('{}', { status: 200 }); };
    const app = Routes.createApp(deps);
    const cases = [
        ['models', { url: 'http://x' }, 'Invalid text service type'],
        ['models', { type: 'other', url: 'bad' }, 'Invalid text service type'],
        ['levels', { url: 'bad' }, 'Invalid text service type'],
        ['levels', { type: 'openai', url: 'bad' }, 'Invalid text endpoint URL'],
        ['levels', { type: 'openai', url: 'http://x' }, 'Invalid levels request'],
        ['levels', { type: 'openai', url: 'http://x', model: '  ' }, 'Invalid levels request'],
        ['levels', { type: 'anthropic', url: 'http://x', model: 5 }, 'Invalid levels request']
    ];
    for (const [route, payload, message] of cases) {
        const response = await app.request(`/api/text/${route}`, { method: 'POST', headers: jsonHeaders, body: JSON.stringify(payload) });
        t.is(response.status, 400);
        t.deepEqual(await response.json(), { error: message }, JSON.stringify(payload));
    }
    t.false(fetchCalled);
});
test('POST /api/text/models asks an anthropic service with its saved key', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.text = textConfig({ type: 'anthropic', url: 'http://host/v1', apiKey: 'own-key' });
    const captured = [];
    deps.fetchImpl = async (input, init) => {
        captured.push([String(input), new Headers(init?.headers).get('x-api-key')]);
        return new Response(JSON.stringify({ data: [{ id: 'a' }] }), { status: 200 });
    };
    const app = Routes.createApp(deps);
    await app.request('/api/text/models', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ id: textServiceId, type: 'anthropic', url: 'http://host/v1' }) });
    await app.request('/api/text/models', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ type: 'anthropic', url: 'http://host/v1' }) });
    const url = 'http://host/v1/models?limit=1000';
    t.deepEqual(captured, [[url, 'own-key'], [url, null]]);
});
test('POST /api/text/levels returns the declared levels, with the saved key for its own origin only', async (t) => {
    const deps = makeMockDeps();
    const captured = [];
    deps.fetchImpl = async (input, init) => {
        captured.push(new Headers(init?.headers).get('authorization'));
        return String(input).endsWith('/props') ? new Response(JSON.stringify({ chat_template_caps: { reasoning_effort_levels: ['low'] } }), { status: 200 }) : new Response('', { status: 404 });
    };
    const app = Routes.createApp(deps);
    for (const url of ['http://localhost:8080/api/v1', 'http://elsewhere:8080/api/v1']) {
        const response = await app.request('/api/text/levels', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ id: textServiceId, type: 'openai', url, model: 'm' }) });
        t.is(response.status, 200);
        t.deepEqual(await response.json(), { levels: ['none', 'low'] });
    }
    t.deepEqual(captured, ['Bearer test-key', 'Bearer test-key', 'Bearer test-key', null, null, null]);
});
test('POST /api/text/levels answers an empty object when the server declares nothing or fails', async (t) => {
    const deps = makeMockDeps();
    let calls = 0;
    deps.fetchImpl = async () => { calls++; throw new TypeError('fetch failed'); };
    const app = Routes.createApp(deps);
    for (const type of ['openai', 'anthropic']) {
        const response = await app.request('/api/text/levels', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ type, url: 'http://x', model: 'm' }) });
        t.is(response.status, 200);
        t.deepEqual(await response.json(), {});
    }
    t.is(calls, 6);
});
async function audioModels(deps, body) {
    return send(Routes.createApp(deps), 'POST', '/api/audio/models', body);
}
test('POST /api/audio/models lists the models that can sing', async (t) => {
    const deps = makeMockDeps();
    const urls = [];
    const params = [{ name: 'lyrics' }, { name: 'duration_sec' }];
    deps.fetchImpl = async (input) => {
        urls.push(String(input));
        return new Response(JSON.stringify({ data: [{ id: 'b', family: 'ace_step', mode: 'offline', params }, { id: 'tts', family: 'x', mode: 'offline', params: [] }, { id: 'a', family: 'ace_music', mode: 'offline', params }] }), { status: 200, headers: jsonHeaders });
    };
    const response = await audioModels(deps, { url: 'http://localhost:9000/' });
    t.is(response.status, 200);
    t.deepEqual(await response.json(), { models: [{ id: 'a' }, { id: 'b' }] });
    t.deepEqual(urls, ['http://localhost:9000/v1/models?include_params=true']);
});
test('POST /api/audio/models uses the saved API key only for the saved endpoint origin', async (t) => {
    const deps = makeMockDeps();
    deps.configStore.config.audio = { url: 'http://localhost:9000', apiKey: 'audio-key', api: 'audio.cpp', model: 'a' };
    const captured = [];
    deps.fetchImpl = async (_input, init) => {
        captured.push(new Headers(init?.headers).get('authorization'));
        return new Response(JSON.stringify({ data: [] }), { status: 200, headers: jsonHeaders });
    };
    for (const body of [{ url: 'http://localhost:9000/sub' }, { url: 'http://elsewhere:9000' }, { url: 'http://elsewhere:9000', apiKey: 'typed' }]) {
        await audioModels(deps, body);
    }
    t.deepEqual(captured, ['Bearer audio-key', null, 'Bearer typed']);
});
test('POST /api/audio/models reports a bad address, a failure and a timeout', async (t) => {
    const deps = makeMockDeps();
    const outcome = async (body) => {
        const response = await audioModels(deps, body);
        return [response.status, await response.json()];
    };
    t.deepEqual(await outcome({ url: 'ftp://x' }), [400, { error: 'Invalid audio endpoint URL' }]);
    deps.fetchImpl = async () => new Response('', { status: 500 });
    t.deepEqual(await outcome({ url: 'http://localhost:9000' }), [502, { error: 'Model discovery failed' }]);
    deps.fetchImpl = async () => new Promise(() => { });
    deps.discoveryTimeoutMs = 20;
    t.deepEqual(await outcome({ url: 'http://localhost:9000' }), [504, { error: 'Model discovery timed out' }]);
});
test('GET /api/status carries the last audio error', async (t) => {
    const deps = makeMockDeps();
    const app = Routes.createApp(deps);
    t.is((await (await app.request('/api/status')).json()).audioError, undefined);
    Object.assign(deps.generator, { audioError: 'audio.cpp has no model x' });
    t.is((await (await app.request('/api/status')).json()).audioError, 'audio.cpp has no model x');
});
test('PUT /api/settings clears the audio error when it saves the audio settings', async (t) => {
    const deps = makeMockDeps();
    let cleared = 0;
    Object.assign(deps.generator, { clearAudioError: () => { cleared++; } });
    const app = Routes.createApp(deps);
    await putSettings(app, { stationName: 'X' });
    await putSettings(app, { audio: { api: 'suno' } });
    t.is(cleared, 0);
    await putSettings(app, { audio: {} });
    t.is(cleared, 1);
});
test('PUT /api/settings takes a boolean for the rejected themes', async (t) => {
    const deps = makeMockDeps();
    const app = Routes.createApp(deps);
    for (const value of [true, false]) {
        t.is((await putSettings(app, { generation: { disableRejectedThemes: value } })).status, 200);
        t.is(deps.configStore.config.generation.disableRejectedThemes, value);
    }
    for (const value of ['true', 1, null]) {
        const refused = await putSettings(app, { generation: { disableRejectedThemes: value } });
        t.is(refused.status, 400);
        t.deepEqual(await refused.json(), { errors: ['generation.disableRejectedThemes must be a boolean'] });
    }
    t.false(deps.configStore.config.generation.disableRejectedThemes);
});
test('GET /api/status carries the themes turned off', async (t) => {
    const deps = makeMockDeps();
    const app = Routes.createApp(deps);
    const themeErrors = [{ band: 'b', themeKey: 'k', reason: 'audio.cpp answered 400: no' }];
    Object.assign(deps.generator, { themeErrors });
    t.deepEqual((await (await app.request('/api/status')).json()).themeErrors, themeErrors);
});
test('PUT /api/themes empties the errors of the themes once they are saved', async (t) => {
    const deps = makeMockDeps();
    let cleared = 0;
    Object.assign(deps.generator, { clearThemeErrors: () => { cleared++; } });
    const app = Routes.createApp(deps);
    const put = async (themes) => app.request('/api/themes', { method: 'PUT', headers: jsonHeaders, body: JSON.stringify({ themes }) });
    t.is((await put('none')).status, 400);
    t.is(cleared, 0);
    t.is((await put([])).status, 200);
    t.is(cleared, 1);
});
test('PUT /api/settings asks audio.cpp for a model and unsets the inference steps', async (t) => {
    const deps = makeMockDeps();
    const app = Routes.createApp(deps);
    for (const model of ['', '  ', 5]) {
        const refused = await putSettings(app, { audio: { api: 'audio.cpp', model } });
        t.deepEqual(await refused.json(), { errors: ['audio.model must be a non-empty string'] });
    }
    t.is((await putSettings(app, { audio: { api: 'audio.cpp', model: 'ace-music-flash' } })).status, 200);
    t.is(deps.configStore.config.audio.model, 'ace-music-flash');
    t.is((await putSettings(app, { generation: { inferenceSteps: 10 } })).status, 200);
    t.is(deps.configStore.config.generation.inferenceSteps, 10);
    t.is((await putSettings(app, { generation: { inferenceSteps: '' } })).status, 200);
    t.false('inferenceSteps' in deps.configStore.config.generation);
});
//# sourceMappingURL=routes.test.js.map