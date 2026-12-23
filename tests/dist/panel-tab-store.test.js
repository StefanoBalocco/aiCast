import test from 'ava';
import { JSDOM } from 'jsdom';
import { activePanelTabId } from '#frontend/panel-nav.js';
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
function installDom() {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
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
function selectedTabIds(doc) {
    return Array.from(doc.querySelectorAll('[role="tab"][aria-selected="true"]')).map((tab) => tab.getAttribute('data-tab') ?? '');
}
function visiblePanelIds(doc) {
    return Array.from(doc.querySelectorAll('section[data-panel]'))
        .filter((panel) => {
        const cls = panel.getAttribute('class') ?? '';
        return -1 === cls.split(' ').indexOf('hidden');
    })
        .map((panel) => panel.getAttribute('data-panel') ?? '');
}
test.serial('activePanelTabId passes a valid stored tab and restores the canonical first tab otherwise', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const dom = installDom();
        await retargetMyopieDocument(dom);
        const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
        const store = new MyopieClass('#absent', () => '');
        store.set('activeTab', 'bands', false);
        t.is(activePanelTabId(store), 'bands', 'a valid stored tab id must pass through unchanged');
        t.is(store.get('activeTab'), 'bands', 'a valid stored tab id must stay in the store');
        store.set('activeTab', 'bogus-tab', false);
        t.is(activePanelTabId(store), 'themes', 'an invalid stored tab id must narrow to the canonical first tab');
        t.is(store.get('activeTab'), 'themes', 'the canonical first tab must be restored in the store');
        store.set('activeTab', 42, false);
        t.is(activePanelTabId(store), 'themes', 'a non-string stored value must narrow to the canonical first tab');
        t.is(store.get('activeTab'), 'themes', 'the canonical first tab must be restored over a non-string value');
        store.del('activeTab', false);
        t.is(activePanelTabId(store), 'themes', 'a missing store value must narrow to the canonical first tab');
        t.is(store.get('activeTab'), 'themes', 'the missing value must be restored in the store');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('an invalid injected store tab id keeps exactly one tab selected with working keyboard and click activation', async (t) => {
    const savedGlobals = captureGlobals();
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    const setOriginal = MyopieClass.prototype.set;
    let store = null;
    MyopieClass.prototype.set = function (path, value, render) {
        if (!store) {
            store = this;
            MyopieClass.prototype.set = setOriginal;
        }
        return setOriginal.call(this, path, value, render);
    };
    try {
        const dom = installDom();
        MyopieClass.t = dom.window.document;
        const appSpecifier = '#frontend/app.js?panel-tab-store';
        await import(appSpecifier);
        await settle();
        const doc = dom.window.document;
        t.truthy(store, 'the booted app must hand its live store to the captured set call');
        if (!store) {
            t.fail('the app store must be captured to inject the invalid tab id');
        }
        else {
            const liveStore = store;
            t.deepEqual(selectedTabIds(doc), ['themes'], 'the boot must select exactly the canonical themes tab');
            t.deepEqual(visiblePanelIds(doc), ['themes'], 'the boot must show exactly the themes panel');
            liveStore.set('activeTab', 'bogus-tab', false);
            t.is(liveStore.get('activeTab'), 'bogus-tab', 'the invalid tab id must be injected into the store');
            const themesTab = doc.querySelector('#tab-themes');
            t.truthy(themesTab, 'the themes tab control must render');
            themesTab.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
            await settle();
            t.deepEqual(selectedTabIds(doc), ['stream'], 'the guarded read must restore the canonical first tab so ArrowLeft wraps from themes to stream');
            t.deepEqual(visiblePanelIds(doc), ['stream'], 'exactly one valid panel must be visible after the keyboard activation');
            t.is(liveStore.get('activeTab'), 'stream', 'the store must hold the activated valid tab id');
            t.is(doc.activeElement?.getAttribute('data-tab'), 'stream', 'the keyboard activation must move focus to the stream tab');
            const bandsTab = doc.querySelector('#tab-bands');
            t.truthy(bandsTab, 'the bands tab control must render');
            bandsTab.click();
            await settle();
            t.deepEqual(selectedTabIds(doc), ['bands'], 'click activation must keep working after the invalid store value');
            t.deepEqual(visiblePanelIds(doc), ['bands'], 'exactly one valid panel must be visible after the click activation');
            t.is(liveStore.get('activeTab'), 'bands', 'the store must hold the clicked valid tab id');
        }
    }
    finally {
        MyopieClass.prototype.set = setOriginal;
        restoreGlobals(savedGlobals);
    }
});
//# sourceMappingURL=panel-tab-store.test.js.map