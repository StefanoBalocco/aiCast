import test from 'ava';
import { JSDOM } from 'jsdom';
import { recordTimers, settle } from './fixtures.js';
const url = 'input[name="audio-url"]';
const key = 'input[name="audio-api-key"]';
const api = 'select[name="audio-api"]';
const model = 'select[name="audio-model"]';
const steps = 'input[name="gen-inference-steps"]';
const refresh = '[data-action="refreshAudioModels"]';
const saved = { url: 'http://localhost:8080', apiKeySet: true, api: 'audio.cpp', model: 'ace-music-flash' };
const listed = { models: [{ id: 'ace-music-flash' }, { id: 'ace-step' }] };
let _boots = 0;
let _stopTimers = () => { };
async function bootPanel(audio, replies = {}, generation = {}) {
    _stopTimers();
    _stopTimers = recordTimers();
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    const log = [];
    const station = 'Station ' + (_boots + 1);
    const config = {
        stationName: station,
        listen: { host: '127.0.0.1', port: 8008 },
        dataDir: './data',
        bands: [],
        themes: [],
        audio: audio,
        text: { active: '', services: [] },
        generation: { audioDuration: 180, lookahead: 1, ...generation }
    };
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    let tick = () => { };
    globalThis.setInterval = ((handler) => {
        tick = handler;
        return 0;
    });
    globalThis.fetch = async (input, init) => {
        const path = input.toString();
        const body = 'string' === typeof init?.body ? JSON.parse(init.body) : {};
        let payload = null;
        let status = 200;
        log.push({ path: path, body: body });
        if ('/api/config' === path) {
            payload = JSON.parse(JSON.stringify(config));
        }
        else if ('/api/status' === path) {
            payload = { onAir: false, listeners: 0, readyCount: 0, generating: false, totalPlays: 0, textErrors: [], themeErrors: [], audioError: replies.audioError?.(), counts: [] };
        }
        else if ('/api/audio/models' === path) {
            payload = await (replies.models ?? (() => listed))(body);
            status = payload ? 200 : 502;
        }
        else if ('/api/settings' === path) {
            payload = {};
        }
        return new Response(JSON.stringify(payload), { status: status });
    };
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
    _boots++;
    await import('#frontend/app.js?audio-panel-' + _boots);
    await settle();
    const doc = dom.window.document;
    const control = (selector) => doc.querySelector(selector);
    const emit = async (selector, name) => {
        control(selector).dispatchEvent(new dom.window.Event(name, { bubbles: true }));
        await settle();
    };
    const type = async (selector, value) => {
        control(selector).value = value;
        await emit(selector, 'input');
    };
    return {
        doc: doc,
        station: station,
        control: control,
        sent: (path) => log.filter((entry) => entry.path === path).map((entry) => entry.body),
        models: () => Array.from(doc.querySelectorAll(model + ' option')).map((option) => option.textContent ?? ''),
        chosen: () => control(model).value,
        text: () => doc.querySelector('#panel-endpoints')?.textContent ?? '',
        type: type,
        leave: (selector) => emit(selector, 'change'),
        pick: async (selector, value) => {
            await type(selector, value);
            await emit(selector, 'change');
        },
        click: async (selector) => {
            control(selector).click();
            await settle();
        },
        poll: async () => {
            tick();
            await settle();
        }
    };
}
test.serial('the model list loads with the configuration, without a saved key left untouched', async (t) => {
    const panel = await bootPanel(saved);
    t.deepEqual(panel.sent('/api/audio/models'), [{ url: saved.url }]);
    t.is(panel.control(api).value, 'audio.cpp');
    t.deepEqual(panel.models(), ['—', 'ace-music-flash', 'ace-step']);
    t.is(panel.chosen(), 'ace-music-flash');
    t.truthy(panel.control(refresh));
});
test.serial('the other APIs show no model and ask for none', async (t) => {
    const panel = await bootPanel({ ...saved, api: 'acestep' });
    t.is(panel.doc.querySelector(model), null);
    t.is(panel.doc.querySelector(refresh), null);
    t.is(panel.sent('/api/audio/models').length, 0);
    await panel.pick(api, 'audio.cpp');
    await settle(450);
    t.deepEqual(panel.sent('/api/audio/models'), [{ url: saved.url }]);
    t.is(panel.chosen(), 'ace-music-flash');
    await panel.pick(api, 'acestep.cpp');
    t.is(panel.doc.querySelector(model), null);
    await settle(450);
    t.is(panel.sent('/api/audio/models').length, 1);
});
test.serial('address and key changes load the list after typing, a key once its field is left', async (t) => {
    const panel = await bootPanel(saved);
    await panel.type(url, 'http://other:8080');
    t.is(panel.sent('/api/audio/models').length, 1);
    await settle(450);
    t.deepEqual(panel.sent('/api/audio/models').at(-1), { url: 'http://other:8080' });
    await panel.type(key, 'typed');
    await settle(450);
    t.is(panel.sent('/api/audio/models').length, 2);
    await panel.leave(key);
    await settle(450);
    t.deepEqual(panel.sent('/api/audio/models').at(-1), { url: 'http://other:8080', apiKey: 'typed' });
    await panel.click('[data-action="removeAudioKey"]');
    await settle(450);
    t.deepEqual(panel.sent('/api/audio/models').at(-1), { url: 'http://other:8080', apiKey: '' });
    await panel.click(refresh);
    t.is(panel.sent('/api/audio/models').length, 5);
});
test.serial('a failed discovery shows inline and keeps the chosen model', async (t) => {
    let reply = listed;
    const panel = await bootPanel(saved, { models: () => reply });
    t.false(panel.text().includes('Model discovery failed'));
    reply = null;
    await panel.click(refresh);
    t.true(panel.text().includes('Model discovery failed'));
    t.is(panel.chosen(), 'ace-music-flash');
    reply = listed;
    await panel.click(refresh);
    t.false(panel.text().includes('Model discovery failed'));
});
test.serial('a saved model outside the list stays visible and chosen', async (t) => {
    const panel = await bootPanel({ ...saved, model: 'elsewhere' });
    t.deepEqual(panel.models(), ['—', 'ace-music-flash', 'ace-step', 'elsewhere']);
    t.is(panel.chosen(), 'elsewhere');
    await panel.type(url, 'http://other:8080');
    await settle(450);
    t.is(panel.chosen(), 'elsewhere');
});
test.serial('a model list that arrives after the address changed is discarded', async (t) => {
    let release = () => { };
    const panel = await bootPanel(saved, {
        models: (body) => saved.url !== body.url ? listed : new Promise((resolve) => {
            release = resolve;
        })
    });
    t.true(panel.control(model).disabled);
    await panel.type(url, 'http://other:8080');
    release({ models: [{ id: 'stale' }] });
    await settle();
    t.false(panel.models().includes('stale'));
    await settle(450);
    t.deepEqual(panel.models(), ['—', 'ace-music-flash', 'ace-step']);
    t.false(panel.control(model).disabled);
});
test.serial('Save Endpoints sends the model of audio.cpp', async (t) => {
    const panel = await bootPanel(saved);
    await panel.pick(model, 'ace-step');
    await panel.click('[data-action="saveEndpoints"]');
    t.deepEqual(panel.sent('/api/settings')[0].audio, { url: saved.url, apiKeySet: true, api: 'audio.cpp', model: 'ace-step' });
});
test.serial('Save Endpoints keeps the chosen model with another API', async (t) => {
    const panel = await bootPanel(saved);
    await panel.pick(model, 'ace-step');
    await panel.pick(api, 'acestep');
    await panel.click('[data-action="saveEndpoints"]');
    t.is(panel.sent('/api/settings')[0].audio.model, 'ace-step');
});
test.serial('the last audio error shows while the status reports one', async (t) => {
    let audioError = 'the server is busy';
    const panel = await bootPanel(saved, { audioError: () => audioError });
    await panel.poll();
    t.is(panel.doc.querySelector('#panel-endpoints .endpoint-note')?.textContent, 'Last audio error: the server is busy');
    audioError = null;
    await panel.poll();
    t.false(panel.text().includes('Last audio error'));
    audioError = 7;
    await panel.poll();
    t.false(panel.text().includes('Last audio error'));
});
test.serial('an absent number of inference steps is an empty field left out of the save', async (t) => {
    const panel = await bootPanel(saved);
    t.is(panel.control(steps).value, '');
    t.is(panel.control(steps).placeholder, 'Model default');
    await panel.click('[data-action="saveGeneration"]');
    t.is(panel.sent('/api/settings')[0].generation.inferenceSteps, undefined);
});
test.serial('clearing the inference steps saves an empty text', async (t) => {
    const panel = await bootPanel(saved, {}, { inferenceSteps: 8 });
    t.is(panel.control(steps).value, '8');
    await panel.pick(steps, '');
    t.is(panel.control(steps).value, '');
    await panel.click('[data-action="saveGeneration"]');
    const own = panel.sent('/api/settings').filter((body) => body.stationName === panel.station);
    t.deepEqual(own.map((body) => body.generation.inferenceSteps), ['']);
});
//# sourceMappingURL=audio-panel.test.js.map