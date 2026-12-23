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
const offAirView = {
    readyVisible: false,
    onAir: false,
    lampClass: 'lamp',
    airStateClass: 'air-state',
    airStateText: 'Off air',
    listeners: 0,
    readyCount: 0,
    totalPlays: 0,
    generating: false,
    bandName: '—',
    title: '—',
    index: '—',
    textApi: 'auto',
    textErrors: [],
    themeErrors: [],
    counts: []
};
const liveView = {
    readyVisible: true,
    onAir: true,
    lampClass: 'lamp on',
    airStateClass: 'air-state on',
    airStateText: 'Live',
    listeners: 2,
    readyCount: 3,
    totalPlays: 5,
    generating: false,
    bandName: 'Band A',
    title: 'Rain Song',
    index: '—',
    textApi: 'chat',
    textErrors: [],
    themeErrors: [],
    counts: statusPayload.counts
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
function panelData(status, overrides = {}) {
    return {
        status: status,
        errors: [],
        streamUrl: 'http://localhost:8008/stream',
        streamHost: '',
        streamPort: '',
        activeTab: 'bands',
        tabs: [
            { id: 'tab-themes', tab: 'themes', controls: 'panel-themes', label: 'Themes', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
            { id: 'tab-bands', tab: 'bands', controls: 'panel-bands', label: 'Bands', ariaSelected: 'true', tabIndex: '0', panelClass: 'tab-panel' },
            { id: 'tab-endpoints', tab: 'endpoints', controls: 'panel-endpoints', label: 'Endpoints', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
            { id: 'tab-generation', tab: 'generation', controls: 'panel-generation', label: 'Generation', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' },
            { id: 'tab-stream', tab: 'stream', controls: 'panel-stream', label: 'Stream Listener', ariaSelected: 'false', tabIndex: '-1', panelClass: 'tab-panel hidden' }
        ],
        textService: -1,
        textView: { serviceOptions: [], serviceDisabled: true, modelPath: '', levelPath: '', modelOptions: [], modelDisabled: true, levelDefault: { value: '', label: '', selected: true }, levelOptions: [], levelDisabled: true, levelNote: '', cards: [] },
        models: [],
        modelsLoading: false,
        modelsError: '',
        savingBands: false,
        savingThemes: false,
        savingEndpoints: false,
        savingGeneration: false,
        savingStream: false,
        savingBandsAria: 'false',
        savingThemesAria: 'false',
        savingEndpointsAria: 'false',
        savingGenerationAria: 'false',
        savingStreamAria: 'false',
        copyFeedback: '',
        ...overrides
    };
}
test('panel renderer emits the status strip and five tab controls', async (t) => {
    const rendererModule = await import('#frontend/panel');
    const render = rendererModule.default;
    const html = render(panelData(offAirView));
    t.true(html.includes('status-strip'), 'status strip must be present');
    for (const tab of ['themes', 'bands', 'endpoints', 'generation', 'stream']) {
        t.true(html.includes(`data-tab="${tab}"`), `tab control "${tab}" must be present`);
    }
});
test('panel renderer shows the off-air defaults for the absent status', async (t) => {
    const rendererModule = await import('#frontend/panel');
    const html = rendererModule.default(panelData(offAirView));
    t.true(html.includes('Off air'), 'the air state must read Off air before any poll');
    t.true(html.includes('class="lamp"'), 'the lamp must be off without an on modifier');
    t.true(html.includes('<span class="listener-count">0</span>'), 'listeners must render numeric zero');
    t.true(html.includes('<span class="seg-value">0</span>'), 'total plays must render numeric zero');
    t.false(html.includes('Songs ready'), 'the ready progress must stay hidden while no status arrived');
    t.false(/aria-busy(?!=")/.test(html), 'no bare aria-busy attribute may be emitted');
});
test('panel renderer shows the live lamp, the Live text, and the ready progress', async (t) => {
    const rendererModule = await import('#frontend/panel');
    const html = rendererModule.default(panelData(liveView));
    t.true(html.includes('class="lamp on"'), 'the on-air lamp must carry the on modifier');
    t.true(html.includes('class="air-state on"'), 'the air state must carry the on modifier');
    t.true(html.includes('>Live</span>'), 'the air state must read Live');
    t.true(html.includes('Songs ready'), 'the ready progress must be revealed by a real status');
    t.true(html.includes('<span class="listener-count">2</span>'), 'listeners must render the polled value');
});
test('panel renderer renders complete aria-busy values and the saving state', async (t) => {
    const rendererModule = await import('#frontend/panel');
    const idleHtml = rendererModule.default(panelData(offAirView, { config: configPayload }));
    t.is((idleHtml.match(/aria-busy="false"/g) ?? []).length, 5, 'every section body must render an explicit aria-busy="false"');
    t.false(/aria-busy(?!=")/.test(idleHtml), 'no bare aria-busy attribute may be emitted');
    const savingHtml = rendererModule.default(panelData(offAirView, {
        config: configPayload,
        savingBands: true,
        savingBandsAria: 'true'
    }));
    t.is((savingHtml.match(/aria-busy="true"/g) ?? []).length, 1, 'exactly the saving section must render aria-busy="true"');
    const sectionBodyTags = savingHtml.match(/<div class="section-body[^>]*>/g) ?? [];
    t.is(sectionBodyTags.length, 5, 'every configured section body must render');
    t.true(sectionBodyTags.some((tag) => tag.includes('inert') && tag.includes('aria-busy="true"')), 'the saving section body must pair inert with aria-busy="true"');
});
test('panel renderer renders the precomputed band card classes', async (t) => {
    const rendererModule = await import('#frontend/panel');
    const decoratedBands = [
        { bandKey: 'abc', name: 'Band A', style: 'dark pop', description: 'desc', language: 'en', isNew: false, cardClass: 'band-card', moveUpDisabled: true, moveDownDisabled: true },
        { name: '', style: '', description: '', isNew: true, cardClass: 'band-card band-new', moveUpDisabled: false, moveDownDisabled: false }
    ];
    const html = rendererModule.default(panelData(offAirView, { config: { ...configPayload, bands: decoratedBands } }));
    t.true(html.includes('band-card band-new'), 'a new band must render the band-new modifier');
    t.true(/data-idx="0"[^>]*class="band-card"/.test(html) || /class="band-card" data-idx="0"/.test(html), 'a saved band must render the plain card class');
});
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
async function bootPanel(query, fetchOverride) {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    globalThis.setInterval = intervalStub;
    globalThis.fetch = fetchOverride;
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
    await import('#frontend/app.js?' + query);
    await settle();
    return { dom: dom };
}
test.serial('the loaded panel renders the complete active tab state and moves it on click', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const boot = await bootPanel('journey-tabs', fetchStub);
        const doc = boot.dom.window.document;
        const themesTab = doc.querySelector('#tab-themes');
        const bandsTab = doc.querySelector('#tab-bands');
        t.is(themesTab?.getAttribute('aria-selected'), 'true', 'the initial active tab must render aria-selected="true"');
        t.is(themesTab?.getAttribute('tabindex'), '0', 'the initial active tab must render tabindex="0"');
        t.is(bandsTab?.getAttribute('aria-selected'), 'false', 'inactive tabs must render aria-selected="false"');
        t.is(bandsTab?.getAttribute('tabindex'), '-1', 'inactive tabs must render tabindex="-1"');
        const themesPanel = doc.querySelector('#panel-themes');
        const bandsPanel = doc.querySelector('#panel-bands');
        t.is(themesPanel?.getAttribute('class'), 'tab-panel', 'the active panel must render the plain tab-panel class');
        t.is(bandsPanel?.getAttribute('class'), 'tab-panel hidden', 'inactive panels must render the hidden modifier');
        bandsTab.click();
        await settle();
        t.is(bandsTab?.getAttribute('aria-selected'), 'true', 'the clicked tab must become selected');
        t.is(bandsTab?.getAttribute('tabindex'), '0', 'the clicked tab must become focusable');
        t.is(themesTab?.getAttribute('aria-selected'), 'false', 'the previous tab must lose selection');
        t.is(bandsPanel?.getAttribute('class'), 'tab-panel', 'the clicked tab panel must be revealed');
        t.is(themesPanel?.getAttribute('class'), 'tab-panel hidden', 'the previous panel must be hidden');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('keyboard navigation moves focus and the active tab by the arrow, Home, and End semantics', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const boot = await bootPanel('journey-keys', fetchStub);
        const dom = boot.dom;
        const doc = boot.dom.window.document;
        const tabByData = (tab) => doc.querySelector('[data-tab="' + tab + '"]');
        const pressKey = async (key, from, expected) => {
            const fromTab = tabByData(from);
            const expectedTab = tabByData(expected);
            t.truthy(fromTab, 'the source tab control must render');
            t.truthy(expectedTab, 'the destination tab control must render');
            fromTab.focus();
            t.is(doc.activeElement, fromTab, 'the source tab must hold focus before the key press');
            fromTab.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: key, bubbles: true, cancelable: true }));
            await settle();
            t.is(doc.activeElement, expectedTab, `the ${key} press must move focus to the ${expected} tab`);
            t.is(expectedTab?.getAttribute('aria-selected'), 'true', `the ${key} press must select the ${expected} tab`);
            t.is(fromTab?.getAttribute('aria-selected'), from === expected ? 'true' : 'false', `the ${key} press must update the ${from} tab selection state`);
        };
        tabByData('themes').focus();
        t.is(doc.activeElement, tabByData('themes'), 'the initially active tab must take focus first');
        await pressKey('ArrowRight', 'themes', 'bands');
        await pressKey('ArrowLeft', 'bands', 'themes');
        await pressKey('End', 'themes', 'stream');
        await pressKey('ArrowRight', 'stream', 'themes');
        await pressKey('ArrowLeft', 'themes', 'stream');
        await pressKey('Home', 'stream', 'themes');
        const themesPanel = doc.querySelector('#panel-themes');
        const streamPanel = doc.querySelector('#panel-stream');
        t.is(themesPanel?.getAttribute('class'), 'tab-panel', 'the final active panel must be visible');
        t.is(streamPanel?.getAttribute('class'), 'tab-panel hidden', 'the panel left by the last key press must be hidden');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('opening the endpoints tab discovers models once and revisiting must not discover again', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const discoveryLog = [];
        const discoveringFetch = async (input, init) => {
            const url = 'string' === typeof input ? input : input.toString();
            if (url.endsWith('/api/text/models')) {
                discoveryLog.push({
                    url: url,
                    method: init?.method ?? '',
                    body: 'string' === typeof init?.body ? init.body : ''
                });
                return new Response(JSON.stringify({ models: [{ id: 'gpt-4' }, { id: 'gpt-4o' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return fetchStub(input, init);
        };
        const boot = await bootPanel('journey-discovery', discoveringFetch);
        const doc = boot.dom.window.document;
        t.is(discoveryLog.length, 0, 'no discovery request may run before the endpoints tab opens');
        const endpointsTab = doc.querySelector('#tab-endpoints');
        endpointsTab.click();
        await settle();
        t.is(discoveryLog.length, 1, 'opening endpoints must issue exactly one discovery request');
        t.is(discoveryLog[0]?.method, 'POST', 'the discovery request must use POST');
        t.is(discoveryLog[0]?.url.endsWith('/api/text/models'), true, 'the discovery request must target /api/text/models');
        const expectedTextUrl = 'http://localhost:8080/api/v1';
        const requestBody = JSON.parse(discoveryLog[0]?.body ?? 'null');
        t.true('object' === typeof requestBody && !!requestBody && expectedTextUrl === requestBody.url, 'the discovery request must carry the configured text URL');
        const endpointsPanel = doc.querySelector('#panel-endpoints');
        t.is(endpointsTab?.getAttribute('aria-selected'), 'true', 'the endpoints tab must become selected');
        t.is(endpointsPanel?.getAttribute('class'), 'tab-panel', 'the endpoints panel must be revealed');
        const modelSelect = doc.querySelector('select[name="text-model"]');
        t.true(!!modelSelect && !modelSelect.disabled, 'the model select must be enabled once discovery completes');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4"]'), 'the first discovered model must render as a select option');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4o"]'), 'the second discovered model must render as a select option');
        const bandsTab = doc.querySelector('#tab-bands');
        bandsTab.click();
        await settle();
        endpointsTab.click();
        await settle();
        t.is(discoveryLog.length, 1, 'returning to endpoints must not issue another discovery request');
        t.is(endpointsPanel?.getAttribute('class'), 'tab-panel', 'the endpoints panel must be revealed again');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('activating endpoints before config loads must not burn the one-time discovery and must discover once config arrives', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const discoveryLog = [];
        let releaseConfig;
        const configGate = new Promise((resolve) => {
            releaseConfig = resolve;
        });
        const delayedFetch = async (input, init) => {
            const url = 'string' === typeof input ? input : input.toString();
            if (url.endsWith('/api/config')) {
                await configGate;
                return new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            if (url.endsWith('/api/text/models')) {
                discoveryLog.push({
                    url: url,
                    method: init?.method ?? ''
                });
                return new Response(JSON.stringify({ models: [{ id: 'gpt-4' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return fetchStub(input, init);
        };
        const boot = await bootPanel('journey-discovery-delayed', delayedFetch);
        const doc = boot.dom.window.document;
        const endpointsTab = doc.querySelector('#tab-endpoints');
        t.truthy(endpointsTab, 'the endpoints tab control must render before config arrives');
        endpointsTab.click();
        await settle();
        releaseConfig?.();
        await settle();
        t.is(discoveryLog.length, 1, 'config arriving while endpoints is active must trigger exactly one discovery request');
        t.is(discoveryLog[0]?.method, 'POST', 'the discovery request must use POST');
        t.is(discoveryLog[0]?.url.endsWith('/api/text/models'), true, 'the discovery request must target /api/text/models');
        const bandsTab = doc.querySelector('#tab-bands');
        bandsTab.click();
        await settle();
        endpointsTab.click();
        await settle();
        t.is(discoveryLog.length, 1, 'later tab revisits must not rediscover');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('changing the text URL invalidates the in-flight discovery response before its debounce', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const discoveryLog = [];
        let discoveryPostCount = 0;
        const deferredFetch = async (input, init) => {
            const url = 'string' === typeof input ? input : input.toString();
            if (url.endsWith('/api/text/models')) {
                discoveryPostCount++;
                return new Promise((resolve) => {
                    discoveryLog.push({ body: 'string' === typeof init?.body ? init.body : '', resolve: resolve });
                });
            }
            return fetchStub(input, init);
        };
        const boot = await bootPanel('journey-discovery-invalidate', deferredFetch);
        const doc = boot.dom.window.document;
        const endpointsTab = doc.querySelector('#tab-endpoints');
        endpointsTab.click();
        await settle();
        t.is(discoveryLog.length, 1, 'opening endpoints must hold exactly one discovery request in flight');
        const urlInput = doc.querySelector('[data-collection="services"] [data-field="url"]');
        t.truthy(urlInput, 'the text URL input must render in the endpoints panel');
        if (urlInput) {
            urlInput.value = 'http://localhost:9999/api/v1';
            urlInput.dispatchEvent(new boot.dom.window.Event('input', { bubbles: true }));
        }
        discoveryLog[0]?.resolve(new Response(JSON.stringify({ models: [{ id: 'stale-a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        await settle();
        t.is(discoveryLog.length, 1, 'the stale response must not add any discovery POST');
        t.is(doc.querySelector('select[name="text-model"] option[value="stale-a"]'), null, 'the stale response must not publish its models');
        t.is(doc.querySelector('select[name="text-model"]')?.value, 'gpt-4', 'the stale response must not clear the selected model');
        await new Promise((resolve) => {
            setTimeout(resolve, 450);
        });
        await settle();
        t.is(discoveryLog.length, 2, 'the debounced rediscovery must issue exactly one more POST');
        const newRequestBody = JSON.parse(discoveryLog[1]?.body ?? 'null');
        t.true('object' === typeof newRequestBody && !!newRequestBody && 'http://localhost:9999/api/v1' === newRequestBody.url, 'the rediscovery must target the new URL');
        discoveryLog[1]?.resolve(new Response(JSON.stringify({ error: 'provider down' }), { status: 500, headers: { 'Content-Type': 'application/json' } }));
        await settle();
        t.is(discoveryLog.length, 2, 'no extra discovery POST may run');
        t.is(discoveryPostCount, 2, 'exactly two discovery POSTs must have occurred');
        t.is(doc.querySelector('select[name="text-model"] option[value="stale-a"]'), null, 'the failed rediscovery must not publish the stale models');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4"]'), 'the failed rediscovery must keep the configured model option');
        const modelSelectAfterFailure = doc.querySelector('select[name="text-model"]');
        t.is(modelSelectAfterFailure?.value, 'gpt-4', 'the failed rediscovery must keep the configured model displayed');
        t.is(doc.querySelector('.endpoint-note')?.textContent, 'Model discovery failed', 'the failed rediscovery must surface the discovery error');
        const bandsTab = doc.querySelector('#tab-bands');
        bandsTab.click();
        await settle();
        endpointsTab.click();
        await settle();
        t.is(discoveryLog.length, 2, 'returning to endpoints must not discover again');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('a failed replacement discovery keeps the previously discovered options and the selected model', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const discoveryBodies = [];
        let discoveryCount = 0;
        const failingFetch = async (input, init) => {
            const url = 'string' === typeof input ? input : input.toString();
            if (url.endsWith('/api/text/models')) {
                discoveryCount++;
                discoveryBodies.push('string' === typeof init?.body ? init.body : '');
                if (1 === discoveryCount) {
                    return new Response(JSON.stringify({ models: [{ id: 'gpt-4' }, { id: 'gpt-4o' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
                }
                return new Response(JSON.stringify({ error: 'provider down' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
            }
            return fetchStub(input, init);
        };
        const boot = await bootPanel('journey-discovery-failure-keeps-models', failingFetch);
        const doc = boot.dom.window.document;
        const endpointsTab = doc.querySelector('#tab-endpoints');
        endpointsTab.click();
        await settle();
        t.is(discoveryCount, 1, 'opening endpoints must run exactly one discovery request');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4"]'), 'the successful discovery must publish the configured model as an option');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4o"]'), 'the successful discovery must publish the additional discovered option');
        const modelSelect = doc.querySelector('select[name="text-model"]');
        t.true(!!modelSelect && !modelSelect.disabled, 'the model select must stay enabled after the successful discovery');
        t.is(modelSelect?.value, 'gpt-4', 'the configured model must stay selected after the successful discovery');
        const urlInput = doc.querySelector('[data-collection="services"] [data-field="url"]');
        t.truthy(urlInput, 'the text URL input must render in the endpoints panel');
        if (urlInput) {
            urlInput.value = 'http://localhost:9999/api/v1';
            urlInput.dispatchEvent(new boot.dom.window.Event('input', { bubbles: true }));
        }
        await new Promise((resolve) => {
            setTimeout(resolve, 450);
        });
        await settle();
        t.is(discoveryCount, 2, 'the debounced rediscovery must issue exactly one more request');
        const newRequestBody = JSON.parse(discoveryBodies[1] ?? 'null');
        t.true('object' === typeof newRequestBody && !!newRequestBody && 'http://localhost:9999/api/v1' === newRequestBody.url, 'the rediscovery must target the new URL');
        t.is(discoveryCount, 2, 'the failed rediscovery must not trigger any further discovery');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4o"]'), 'the failed rediscovery must keep the previously discovered option selectable');
        t.truthy(doc.querySelector('select[name="text-model"] option[value="gpt-4"]'), 'the failed rediscovery must keep the configured model option visible');
        const modelSelectAfterFailure = doc.querySelector('select[name="text-model"]');
        t.true(!!modelSelectAfterFailure && !modelSelectAfterFailure.disabled, 'the failed rediscovery must leave the model select enabled');
        t.is(modelSelectAfterFailure?.value, 'gpt-4', 'the failed rediscovery must keep the configured model displayed');
        t.is(doc.querySelector('.endpoint-note')?.textContent, 'Model discovery failed', 'the failed rediscovery must surface the discovery error');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('a save operation renders inert and aria-busy="true", then restores them', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        let releaseBands;
        const deferredFetch = async (input, init) => {
            const url = 'string' === typeof input ? input : input.toString();
            if (url.endsWith('/api/bands')) {
                await new Promise((resolve) => {
                    releaseBands = resolve;
                });
                return new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            return fetchStub(input, init);
        };
        const boot = await bootPanel('journey-save', deferredFetch);
        const doc = boot.dom.window.document;
        const bandsBody = doc.querySelector('#panel-bands .section-body');
        t.truthy(bandsBody, 'the bands section body must render');
        const saveButton = doc.querySelector('[data-action="saveBands"]');
        t.truthy(saveButton, 'the bands save button must render');
        saveButton.click();
        await settle();
        t.is(bandsBody?.getAttribute('aria-busy'), 'true', 'the saving section must render aria-busy="true"');
        t.true(!!bandsBody && bandsBody.hasAttribute('inert'), 'the saving section must render the inert flag');
        t.true(!!saveButton && saveButton.disabled, 'the saving save button must render disabled');
        releaseBands?.();
        await settle();
        t.is(bandsBody?.getAttribute('aria-busy'), 'false', 'the section must restore aria-busy="false" after the save');
        t.true(!!bandsBody && !bandsBody.hasAttribute('inert'), 'the section must drop the inert flag after the save');
        t.true(!!saveButton && !saveButton.disabled, 'the save button must be enabled again after the save');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
async function bootWithSavedKeys(query) {
    const saves = [];
    const discoveries = [];
    const boot = await bootPanel(query, async (input, init) => {
        const url = 'string' === typeof input ? input : input.toString();
        let returnValue;
        if (url.endsWith('/api/config')) {
            returnValue = new Response(JSON.stringify({
                ...configPayload,
                audio: { url: 'http://localhost:8001', api: 'acestep', apiKeySet: true },
                text: { active: 'a', services: [{ id: 'a', enabled: true, name: 'Local server', type: 'openai', url: 'http://localhost:8080/api/v1', model: 'gpt-4', apiKeySet: true }] }
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else if (url.endsWith('/api/settings')) {
            saves.push(JSON.parse(init?.body));
            returnValue = new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else if (url.endsWith('/api/text/models')) {
            discoveries.push(JSON.parse(init?.body));
            returnValue = new Response(JSON.stringify({ models: [{ id: 'gpt-4' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else {
            returnValue = await fetchStub(input, init);
        }
        return returnValue;
    });
    const doc = boot.dom.window.document;
    doc.querySelector('#tab-endpoints').click();
    await settle();
    return { doc, event: (name) => new boot.dom.window.Event(name, { bubbles: true }), saves, discoveries };
}
test.serial('saving endpoints with untouched key fields leaves the saved keys to the server', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const { doc, event, saves, discoveries } = await bootWithSavedKeys('journey-keys-kept');
        t.false('apiKey' in (discoveries[0] ?? { apiKey: '' }), 'the discovery must rely on the saved key');
        const keyInput = doc.querySelector('[data-collection="services"] [data-field="apiKey"]');
        t.is(keyInput.value, '');
        keyInput.value = 'x';
        keyInput.dispatchEvent(event('input'));
        keyInput.value = '';
        keyInput.dispatchEvent(event('input'));
        doc.querySelector('[data-action="saveEndpoints"]').click();
        await settle();
        t.is(saves.length, 1);
        t.false('apiKey' in saves[0].text.services[0]);
        t.false('apiKey' in saves[0].audio);
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('saving endpoints sends a newly typed key', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const { doc, event, saves } = await bootWithSavedKeys('journey-keys-typed');
        const keyInput = doc.querySelector('[data-collection="services"] [data-field="apiKey"]');
        keyInput.value = 'typed-key';
        keyInput.dispatchEvent(event('input'));
        doc.querySelector('[data-action="saveEndpoints"]').click();
        await settle();
        t.is(saves[0]?.text.services[0]?.apiKey, 'typed-key');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('Remove key hides the saved-key note and clears that key on save', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const { doc, saves } = await bootWithSavedKeys('journey-keys-removed');
        const removeButton = doc.querySelector('[data-action="removeAudioKey"]');
        t.truthy(removeButton, 'a saved key must offer its removal');
        removeButton?.click();
        await settle();
        t.is(doc.querySelector('[data-action="removeAudioKey"]'), null);
        t.truthy(doc.querySelector('[data-action="removeServiceKey"]'), 'the other endpoint keeps its key');
        doc.querySelector('[data-action="saveEndpoints"]').click();
        await settle();
        t.is(saves[0]?.audio.apiKey, '');
        t.false('apiKey' in saves[0].text.services[0]);
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('frontend app boots against normal artifacts and renders the panel', async (t) => {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    const savedGlobals = captureGlobals();
    try {
        globalThis.window = dom.window;
        globalThis.document = dom.window.document;
        globalThis.Node = dom.window.Node;
        globalThis.HTMLElement = dom.window.HTMLElement;
        globalThis.Element = dom.window.Element;
        globalThis.location = dom.window.location;
        Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
        globalThis.fetch = fetchStub;
        globalThis.setInterval = intervalStub;
        const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
        MyopieClass.t = dom.window.document;
        await import('#frontend/app.js');
        await settle();
        const appEl = dom.window.document.getElementById('app');
        t.truthy(appEl);
        t.true(0 < appEl.children.length, 'panel root must be rendered');
        t.is(dom.window.document.querySelectorAll('[data-tab]').length, 5, 'five tab controls must be rendered');
        const heading = dom.window.document.querySelector('h1.visually-hidden');
        t.truthy(heading);
        t.is(heading?.textContent, 'aiCast control panel');
        const listenerCount = dom.window.document.querySelector('.listener-count');
        t.is(listenerCount?.textContent, '2', 'a fetched status field must be rendered');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
//# sourceMappingURL=frontend-journey.test.js.map