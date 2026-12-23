import test from 'ava';
import { JSDOM } from 'jsdom';
import { settle, stubPopover } from './fixtures.js';
let _boots = 0;
async function bootPanel(status = { textService: 'a' }, overrides = {}) {
    await settle(450);
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    const log = [];
    const players = [];
    const play = { reply: () => Promise.resolve() };
    const config = {
        stationName: 'Test Station',
        listen: { host: '127.0.0.1', port: 8008 },
        dataDir: './data',
        bands: [{ bandKey: 'k1', name: 'Band A', style: 'pop', description: '' }, { bandKey: 'k2', name: 'Band B', style: 'rock', description: '', language: 'it' }],
        themes: [{ band: 'k1', prompt: 'rain', enabled: true, themeKey: 'rain' }, { band: 'k2', prompt: 'sun', enabled: true, audioDuration: 90, themeKey: 'sun' }],
        audio: { url: 'http://localhost:8001', apiKeySet: true, api: 'acestep', model: '' },
        text: { active: 'a', services: [{ id: 'a', enabled: true, name: 'Home server', type: 'openai', url: 'http://localhost:8080/v1', apiKeySet: true, model: 'small' }, { id: 'b', enabled: true, name: '', type: 'openai', url: 'http://attic/v1', apiKeySet: false, model: 'big' }] },
        generation: { audioDuration: 180, lookahead: 1 },
        ...overrides
    };
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    stubPopover(globalThis.window);
    globalThis.Audio = class extends dom.window.EventTarget {
        constructor(url) {
            super();
            const target = this;
            const calls = [];
            players.push({
                url: url,
                calls: calls,
                emit: async (name) => {
                    target.dispatchEvent(new dom.window.Event(name));
                    await settle();
                }
            });
            Object.assign(this, {
                play: () => {
                    calls.push('play');
                    return play.reply();
                },
                pause: () => {
                    calls.push('pause');
                },
                removeAttribute: (name) => {
                    calls.push('remove ' + name);
                },
                load: () => {
                    calls.push('load');
                }
            });
        }
    };
    let tick = () => { };
    globalThis.setInterval = ((handler) => {
        tick = handler;
        return 0;
    });
    globalThis.fetch = async (input, init) => {
        const path = input.toString();
        const body = 'string' === typeof init?.body ? JSON.parse(init.body) : {};
        let payload = {};
        let code = 200;
        log.push({ path: path, body: body });
        if ('/api/config' === path) {
            payload = config;
        }
        else if ('/api/status' === path) {
            code = status.failed ? 500 : 200;
            payload = { onAir: false, listeners: 0, readyCount: 0, generating: false, totalPlays: 0, textErrors: status.textErrors ?? [], themeErrors: status.themeErrors ?? [], audioError: status.audioError ?? null, textService: status.textService ?? null, counts: [] };
        }
        else if ('/api/text/models' === path) {
            payload = { models: [{ id: 'small' }, { id: 'big' }] };
        }
        else if ('/api/bands' === path) {
            config.bands = body.bands;
            config.themes = config.themes.filter((theme) => body.bands.some((band) => band.bandKey === theme.band));
        }
        else if ('/api/themes' === path) {
            config.themes = body.themes.map((theme) => ({ ...theme, themeKey: theme.prompt }));
        }
        else if ('/api/settings' === path) {
            const { audio, text, ...rest } = body;
            Object.assign(config, rest);
        }
        return new Response(JSON.stringify(payload), { status: code });
    };
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
    _boots++;
    await import('#frontend/app.js?panel-improvements-' + _boots);
    await settle();
    const doc = dom.window.document;
    const one = (selector) => doc.querySelector(selector);
    return {
        doc: doc,
        status: status,
        players: players,
        play: play,
        one: one,
        sent: (path) => log.filter((entry) => entry.path === path).map((entry) => entry.body),
        type: async (selector, value) => {
            one(selector).value = value;
            one(selector).dispatchEvent(new dom.window.Event('input', { bubbles: true }));
            one(selector).dispatchEvent(new dom.window.Event('change', { bubbles: true }));
            await settle();
        },
        click: async (selector) => {
            one(selector).click();
            await settle();
        },
        poll: async () => {
            tick();
            await settle();
        },
        problems: () => Array.from(doc.querySelectorAll('.problems button')).map((button) => button.textContent ?? ''),
        unsaved: () => Array.from(doc.querySelectorAll('[role="tab"].unsaved')).map((tab) => tab.getAttribute('data-tab') ?? ''),
        warns: () => {
            const event = new dom.window.Event('beforeunload', { cancelable: true });
            dom.window.dispatchEvent(event);
            return event.defaultPrevented;
        }
    };
}
const prompt = '#panel-themes [data-idx="0"] [data-field="prompt"]';
const station = 'input[name="station-name"]';
const host = 'input[name="stream-host"]';
const port = 'input[name="stream-port"]';
const audioKey = 'input[name="audio-api-key"]';
const card = (index, field) => `[data-collection="services"] [data-idx="${index}"] [data-field="${field}"]`;
test.serial('the problems of the radio show in the rail and open Endpoints', async (t) => {
    const panel = await bootPanel();
    const row = panel.one('.console-rail .problems');
    t.is(row.getAttribute('aria-live'), 'polite');
    t.deepEqual(panel.problems(), []);
    panel.status.audioError = 'the server is busy';
    panel.status.textErrors = [{ service: 'a', reason: 'the key was refused' }, { service: 'b', reason: 'no reply' }];
    panel.status.textService = null;
    await panel.poll();
    t.deepEqual(panel.problems(), ['Audio: the server is busy', 'Home server is off: the key was refused', 'openai-attic-v1 is off: no reply']);
    const first = panel.one('.problems button');
    t.is(first.title, 'Audio: the server is busy');
    await panel.poll();
    t.is(panel.one('.problems button'), first);
    await panel.click('.problems button');
    t.is(panel.one('#tab-endpoints').getAttribute('aria-selected'), 'true');
    panel.status.failed = true;
    await panel.poll();
    t.deepEqual(panel.problems(), []);
    panel.status.failed = false;
    panel.status.audioError = null;
    panel.status.textErrors = [];
    await panel.poll();
    t.deepEqual(panel.problems(), ['No text service in use']);
});
test.serial('a tab is marked while its Save would send something else', async (t) => {
    const panel = await bootPanel();
    await panel.click('#tab-endpoints');
    t.deepEqual(panel.unsaved(), []);
    t.false(panel.warns());
    t.is(panel.one('#tab-themes').getAttribute('aria-label'), 'Themes');
    const edits = [
        ['themes', prompt, 'snow', 'rain'],
        ['themes', '#panel-themes [data-idx="0"] [data-field="audioDuration"]', '60', ''],
        ['bands', '#panel-bands [data-idx="0"] [data-field="language"]', 'fr', ''],
        ['endpoints', audioKey, 'typed', ''],
        ['endpoints', card(0, 'apiKey'), 'typed', ''],
        ['endpoints', card(1, 'apiKey'), 'typed', ''],
        ['generation', station, 'Other', 'Test Station'],
        ['generation', 'input[name="gen-inference-steps"]', '8', '']
    ];
    for (const [tab, selector, value, back] of edits) {
        await panel.type(selector, value);
        t.deepEqual(panel.unsaved(), [tab], selector);
        t.true(panel.warns());
        await panel.type(selector, back);
        t.deepEqual(panel.unsaved(), [], selector);
    }
    await panel.type(host, '0.0.0.0');
    await panel.type(port, '9000');
    t.deepEqual(panel.unsaved(), ['stream']);
    t.is(panel.one('#tab-stream').getAttribute('aria-label'), 'Stream Listener, unsaved changes');
    await panel.type(port, '');
    t.deepEqual(panel.unsaved(), []);
    await panel.click('[data-action="removeServiceKey"]');
    t.deepEqual(panel.unsaved(), ['endpoints']);
});
test.serial('the buttons that change a tab mark it', async (t) => {
    const panel = await bootPanel();
    const toggle = '#panel-themes [data-idx="0"] [data-action="toggleTheme"]';
    await panel.click(toggle);
    t.deepEqual(panel.unsaved(), ['themes']);
    await panel.click(toggle);
    t.deepEqual(panel.unsaved(), []);
    await panel.click('[data-action="addService"]');
    t.deepEqual(panel.unsaved(), ['endpoints']);
    await panel.click('[data-collection="services"] [data-idx="2"] [data-action="removeService"]');
    t.deepEqual(panel.unsaved(), []);
});
test.serial('saving a tab keeps the unsaved changes of the others', async (t) => {
    const panel = await bootPanel();
    await panel.type(prompt, 'snow');
    await panel.type('#panel-bands [data-idx="0"] [data-field="name"]', 'Renamed');
    await panel.type(audioKey, 'typed');
    await panel.type(card(0, 'name'), 'Cellar');
    await panel.type('select[name="text-service"]', 'b');
    await panel.type(host, '0.0.0.0');
    await panel.type(port, '9000');
    await panel.type(station, 'Other');
    await panel.click('[data-action="saveGeneration"]');
    t.deepEqual(panel.unsaved(), ['themes', 'bands', 'endpoints', 'stream']);
    t.is(panel.one(prompt).value, 'snow');
    t.is(panel.one(audioKey).value, 'typed');
    t.is(panel.one(card(0, 'name')).value, 'Cellar');
    t.is(panel.one('select[name="text-service"]').value, 'b');
    t.is(panel.one(host).value, '0.0.0.0');
    t.is(panel.one(station).value, 'Other');
    await panel.click('[data-action="saveThemes"]');
    t.deepEqual(panel.unsaved(), ['bands', 'endpoints', 'stream']);
    await panel.click('[data-action="saveStream"]');
    t.deepEqual(panel.unsaved(), ['bands', 'endpoints']);
    await panel.click('[data-action="saveBands"]');
    t.deepEqual(panel.unsaved(), ['endpoints']);
    await panel.click('[data-action="saveEndpoints"]');
    t.deepEqual(panel.unsaved(), []);
    const settings = panel.sent('/api/settings').at(-1);
    t.is(settings.audio.apiKey, 'typed');
    t.is(settings.text.active, 'b');
    t.false(panel.warns());
});
test.serial('saving Bands after removing one leaves Themes without a mark', async (t) => {
    const panel = await bootPanel();
    await panel.click('#panel-bands [data-idx="0"] [data-action="removeBand"]');
    await panel.click('[data-action="answerYes"]');
    t.deepEqual(panel.unsaved(), ['themes', 'bands']);
    await panel.click('[data-action="saveBands"]');
    t.deepEqual(panel.unsaved(), []);
    t.is(panel.doc.querySelectorAll('#panel-themes [data-idx]').length, 1);
});
test.serial('a service turned off by the daemon is not an unsaved change', async (t) => {
    const panel = await bootPanel();
    panel.status.textErrors = [{ service: 'b', reason: 'no reply' }];
    await panel.poll();
    t.false(panel.one(card(1, 'enabled')).checked);
    t.deepEqual(panel.unsaved(), []);
    await panel.type(card(0, 'name'), 'Cellar');
    panel.status.textErrors = [{ service: 'a', reason: 'no reply' }];
    await panel.poll();
    t.deepEqual(panel.unsaved(), ['endpoints']);
    await panel.type(card(0, 'name'), 'Home server');
    t.deepEqual(panel.unsaved(), []);
});
test.serial('rows move with arrow buttons and keep their values, and the duration is labelled', async (t) => {
    const panel = await bootPanel();
    for (const [action, label, arrow] of [['moveThemeUp', 'Move theme up', '↑'], ['moveThemeDown', 'Move theme down', '↓'], ['moveBandUp', 'Move band up', '↑'], ['moveBandDown', 'Move band down', '↓']]) {
        const button = panel.one(`[data-action="${action}"]`);
        t.deepEqual([button.textContent, button.title, button.getAttribute('aria-label')], [arrow, label, label]);
    }
    const duration = panel.one('#panel-themes [data-field="audioDuration"]');
    t.is(duration.closest('label')?.textContent?.trim(), 'Duration (s)');
    await panel.type(prompt, 'snow');
    await panel.type('#panel-bands [data-idx="0"] [data-field="name"]', 'Renamed');
    await panel.click('#panel-themes [data-idx="0"] [data-action="moveThemeDown"]');
    await panel.click('#panel-bands [data-idx="0"] [data-action="moveBandDown"]');
    const values = (field, section) => Array.from(panel.doc.querySelectorAll(`#panel-${section} [data-field="${field}"]`)).map((entry) => entry.value);
    t.deepEqual(values('prompt', 'themes'), ['sun', 'snow']);
    t.deepEqual(values('audioDuration', 'themes'), ['90', '']);
    t.deepEqual(values('name', 'bands'), ['Band B', 'Renamed']);
});
const sunOff = { band: 'k2', themeKey: 'sun', reason: 'the lyrics were refused' };
const toggle = (index) => `#panel-themes [data-idx="${index}"] [data-action="toggleTheme"]`;
test.serial('a theme turned off by the daemon shows on its row and in the rail', async (t) => {
    const panel = await bootPanel();
    const pressed = (index) => panel.one(toggle(index)).getAttribute('aria-pressed') ?? '';
    const note = (index) => panel.doc.querySelector(`#panel-themes [data-idx="${index}"] .endpoint-note`)?.textContent ?? '';
    panel.status.themeErrors = [sunOff];
    await panel.poll();
    t.deepEqual([pressed(0), pressed(1), note(0), note(1)], ['true', 'false', '', 'Disabled after an error: the lyrics were refused']);
    t.deepEqual(panel.problems(), ['Theme 2 is off: the lyrics were refused']);
    t.deepEqual(panel.unsaved(), []);
    await panel.click('#tab-endpoints');
    await panel.click('.problems button');
    t.is(panel.one('#tab-themes').getAttribute('aria-selected'), 'true');
    await panel.click('#panel-themes [data-idx="1"] [data-action="moveThemeUp"]');
    t.deepEqual(panel.problems(), ['Theme 1 is off: the lyrics were refused']);
    t.is(note(0), 'Disabled after an error: the lyrics were refused');
    await panel.click(toggle(0));
    await panel.poll();
    t.deepEqual([pressed(0), note(0)], ['true', '']);
    panel.status.failed = true;
    await panel.poll();
    panel.status.failed = false;
    await panel.poll();
    t.is(pressed(0), 'true');
    panel.status.themeErrors = [];
    await panel.poll();
    panel.status.themeErrors = [sunOff];
    await panel.poll();
    t.is(pressed(0), 'false');
});
test.serial('a tab with changes keeps them when the daemon turns a theme off', async (t) => {
    const panel = await bootPanel();
    await panel.type(prompt, 'snow');
    await panel.click('[data-action="addTheme"]');
    panel.status.themeErrors = [sunOff];
    await panel.poll();
    t.deepEqual(panel.unsaved(), ['themes']);
    t.is(panel.one(toggle(2)).getAttribute('aria-pressed'), 'true');
    await panel.type(prompt, 'rain');
    await panel.click('#panel-themes [data-idx="2"] [data-action="removeTheme"]');
    t.deepEqual(panel.unsaved(), []);
});
test.serial('a status without the theme errors is a failed poll', async (t) => {
    const panel = await bootPanel();
    panel.status.themeErrors = [{ band: 'k2', reason: 'x' }];
    await panel.poll();
    t.deepEqual(panel.problems(), []);
    t.is(panel.one(toggle(1)).getAttribute('aria-pressed'), 'true');
});
test.serial('the themes turned off share one entry of the rail', async (t) => {
    const panel = await bootPanel();
    panel.status.themeErrors = [sunOff, { band: 'k1', themeKey: 'rain', reason: 'too long' }];
    await panel.poll();
    t.deepEqual(panel.problems(), ['Themes 1, 2 are off: too long']);
    await panel.click('#panel-themes [data-idx="0"] [data-action="removeTheme"]');
    t.deepEqual(panel.problems(), ['Theme 1 is off: the lyrics were refused']);
});
test.serial('a theme is added once a band is saved', async (t) => {
    const panel = await bootPanel({ textService: 'a' }, { bands: [], themes: [] });
    const add = panel.one('[data-action="addTheme"]');
    t.true(add.disabled);
    const note = panel.doc.getElementById(add.getAttribute('aria-describedby') ?? '');
    t.is(note?.textContent, 'Add and save a band first.');
    await panel.click('[data-action="addBand"]');
    t.true(panel.one('[data-action="addTheme"]').disabled);
});
test.serial('with a saved band the themes take a new entry', async (t) => {
    const panel = await bootPanel();
    t.false(panel.one('[data-action="addTheme"]').disabled);
    t.is(panel.doc.getElementById('add-theme-note'), null);
});
const rejected = 'input[name="gen-disable-rejected"]';
test.serial('the option to turn off rejected themes is saved as a boolean and counts as a change', async (t) => {
    const panel = await bootPanel();
    const box = panel.one(rejected);
    t.is(box.closest('label')?.textContent?.trim(), 'Turn off a theme when the audio server rejects its song');
    t.false(box.checked);
    await panel.click(rejected);
    t.deepEqual(panel.unsaved(), ['generation']);
    await panel.click(rejected);
    t.deepEqual(panel.unsaved(), []);
    await panel.click('[data-action="saveGeneration"]');
    const sent = () => (panel.sent('/api/settings').at(-1)?.generation).disableRejectedThemes;
    t.is(sent(), false);
    await panel.click(rejected);
    await panel.click('[data-action="saveGeneration"]');
    t.is(sent(), true);
    t.true(panel.one(rejected).checked);
    t.deepEqual(panel.unsaved(), []);
});
test.serial('the option follows the server value after a load and stays while unsaved', async (t) => {
    const generation = { audioDuration: 180, lookahead: 1, disableRejectedThemes: true };
    const panel = await bootPanel({ textService: 'a' }, { generation: generation });
    t.true(panel.one(rejected).checked);
    await panel.click(rejected);
    await panel.type(prompt, 'snow');
    await panel.click('[data-action="saveThemes"]');
    t.false(panel.one(rejected).checked);
    t.deepEqual(panel.unsaved(), ['generation']);
    await panel.click(rejected);
    generation.disableRejectedThemes = false;
    await panel.type(prompt, 'fog');
    await panel.click('[data-action="saveThemes"]');
    t.false(panel.one(rejected).checked);
    t.deepEqual(panel.unsaved(), []);
});
test.serial('Listen plays the shown stream with a new connection at every start', async (t) => {
    const panel = await bootPanel();
    const button = '[data-action="toggleListen"]';
    const text = () => panel.one(button).textContent ?? '';
    const feedback = () => panel.one('.copy-feedback')?.textContent ?? '';
    t.is(text(), 'Listen');
    t.truthy(panel.one('.status-strip ' + button + ' ~ a'));
    await panel.click(button);
    t.is(text(), 'Stop');
    t.is(panel.players[0].url, 'http://localhost:8008/stream');
    t.deepEqual(panel.players[0].calls, ['play']);
    await panel.click(button);
    t.is(text(), 'Listen');
    t.deepEqual(panel.players[0].calls, ['play', 'pause', 'remove src', 'load']);
    await panel.click(button);
    t.is(panel.players.length, 2);
    await panel.players[0].emit('error');
    await panel.players[0].emit('ended');
    t.is(text(), 'Stop');
    await panel.players[1].emit('ended');
    t.is(text(), 'Listen');
    t.is(feedback(), '');
    await panel.click(button);
    await panel.players[2].emit('error');
    t.is(text(), 'Listen');
    t.is(feedback(), 'Cannot play the stream');
});
test.serial('a refused play shows the failure, a play cut by Stop shows nothing', async (t) => {
    const panel = await bootPanel();
    const button = '[data-action="toggleListen"]';
    let reject = () => { };
    panel.play.reply = () => new Promise((_resolve, refuse) => {
        reject = refuse;
    });
    await panel.click(button);
    await panel.click(button);
    reject(new Error('aborted'));
    await settle();
    t.is(panel.doc.querySelector('.copy-feedback'), null);
    await panel.click(button);
    reject(new Error('refused'));
    await settle();
    t.is(panel.one(button).textContent, 'Listen');
    t.is(panel.one('.copy-feedback').textContent, 'Cannot play the stream');
});
//# sourceMappingURL=panel-improvements.test.js.map