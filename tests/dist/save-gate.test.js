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
    text: { active: 'a', services: [{ id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', apiKeySet: false, model: '' }] },
    generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
};
const intervalStub = (() => 0);
function captureGlobals() {
    return {
        window: globalThis.window,
        document: globalThis.document,
        node: globalThis.Node,
        htmlElement: globalThis.HTMLElement,
        element: globalThis.Element,
        location: globalThis.location,
        navigator: globalThis.navigator,
        fetch: globalThis.fetch,
        setInterval: globalThis.setInterval
    };
}
function restoreGlobals(globals) {
    globalThis.window = globals.window;
    globalThis.document = globals.document;
    globalThis.Node = globals.node;
    globalThis.HTMLElement = globals.htmlElement;
    globalThis.Element = globals.element;
    globalThis.location = globals.location;
    Object.defineProperty(globalThis, 'navigator', { value: globals.navigator, configurable: true, writable: true });
    globalThis.fetch = globals.fetch;
    globalThis.setInterval = globals.setInterval;
}
async function bootPanel(query, held) {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    globalThis.setInterval = intervalStub;
    globalThis.fetch = async (input, _init) => {
        const url = 'string' === typeof input ? input : input.toString();
        let returnValue;
        if (url.endsWith('/api/config')) {
            returnValue = new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else if (url.endsWith('/api/themes')) {
            await held;
            returnValue = new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else {
            returnValue = new Response('{}', { status: 404 });
        }
        return returnValue;
    };
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
    await import('#frontend/app.js?' + query);
    await settle();
    return { dom: dom };
}
test.serial('a save button is disabled only while its save runs', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        let release = () => { };
        const boot = await bootPanel('save-gate', new Promise((resolve) => {
            release = resolve;
        }));
        const doc = boot.dom.window.document;
        const disabled = () => ['saveBands', 'saveThemes', 'saveEndpoints', 'saveGeneration', 'saveStream'].filter((action) => doc.querySelector(`[data-action="${action}"]`).disabled);
        t.deepEqual(disabled(), []);
        doc.querySelector('[data-action="saveThemes"]').click();
        await settle();
        t.deepEqual(disabled(), ['saveThemes']);
        release();
        await settle();
        t.deepEqual(disabled(), []);
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
//# sourceMappingURL=save-gate.test.js.map