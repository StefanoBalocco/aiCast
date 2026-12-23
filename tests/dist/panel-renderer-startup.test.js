import test from 'ava';
import { JSDOM } from 'jsdom';
import { settle } from './fixtures.js';
const configPayload = {
    stationName: 'Test Station',
    listen: { host: '127.0.0.1', port: 8008 },
    dataDir: './data',
    bands: [{ bandKey: 'abc', name: 'Band A', style: 'dark pop', description: '', language: 'en' }],
    themes: [{ band: 'abc', prompt: 'rain', enabled: true }],
    audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
    text: { active: 'a', services: [{ id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKeySet: false, model: 'gpt-4' }] },
    generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
};
const statusPayload = {
    onAir: true,
    listeners: 2,
    current: { bandKey: 'abc', themeKey: 'rain', bandName: 'Band A', title: 'Rain Song', index: 0, position: 0 },
    readyCount: 3,
    generating: false,
    totalPlays: 5,
    textApi: 'chat',
    textErrors: [],
    themeErrors: [],
    counts: [
        { bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [{ name: 'rain', plays: 5, enabled: true, live: true, next: false, nextForced: false }] }
    ]
};
const fetchStub = async (input, _init) => {
    const url = 'string' === typeof input ? input : input.toString();
    if (url.endsWith('/api/config')) {
        return new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/api/status')) {
        return new Response(JSON.stringify(statusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('{}', { status: 404 });
};
const intervalStub = (() => 0);
function installDom(bodyHtml) {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body>' + bodyHtml + '</body></html>', { url: 'http://localhost:8008/' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    globalThis.fetch = fetchStub;
    globalThis.setInterval = intervalStub;
    return dom;
}
async function retargetMyopieDocument(dom) {
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
}
test.serial('startup boots with the production-shaped versioned renderer URL', async (t) => {
    installDom('<main id="app"></main>');
    document.body.dataset.panelRenderer = './panel.min.mjs?1234567890';
    const presentSpec = '#frontend/app.js?present';
    await import(presentSpec);
    await settle();
    const appEl = document.getElementById('app');
    t.truthy(appEl);
    t.true(0 < appEl.children.length, 'panel root must be rendered');
    t.is(document.querySelectorAll('[data-tab]').length, 5, 'five tab controls must be rendered');
    const listenerCount = document.querySelector('.listener-count');
    t.is(listenerCount?.textContent, '2', 'a fetched status field must be rendered');
});
test.serial('startup falls back to the package alias when the body renderer specifier is absent', async (t) => {
    const dom = installDom('<main id="app"></main>');
    await retargetMyopieDocument(dom);
    const absentSpec = '#frontend/app.js?absent';
    await import(absentSpec);
    await settle();
    const appEl = document.getElementById('app');
    t.truthy(appEl);
    t.true(0 < appEl.children.length, 'panel root must be rendered');
    t.is(document.querySelectorAll('[data-tab]').length, 5, 'five tab controls must be rendered');
});
//# sourceMappingURL=panel-renderer-startup.test.js.map