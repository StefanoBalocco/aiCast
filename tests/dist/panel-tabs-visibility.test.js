import test from 'ava';
import { JSDOM } from 'jsdom';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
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
function observePanels(doc) {
    const expectedForms = {
        themes: '[data-action="addTheme"]',
        bands: 'input[data-field="name"]',
        endpoints: 'input[name="audio-url"]',
        generation: 'input[name="gen-audio-duration"]',
        stream: 'input[name="stream-port"]'
    };
    const observations = [];
    const sections = doc.querySelectorAll('section[data-panel]');
    for (const section of sections) {
        const panel = section.getAttribute('data-panel') ?? '';
        const classAttribute = section.getAttribute('class') ?? '';
        observations.push({
            panel: panel,
            hidden: -1 !== classAttribute.split(' ').indexOf('hidden'),
            sectionTitle: (section.querySelector('h2')?.textContent ?? '').trim(),
            formPresent: !!section.querySelector(expectedForms[panel] ?? '[data-action]')
        });
    }
    return observations;
}
function visiblePanelNames(observations) {
    return observations.filter((observation) => !observation.hidden).map((observation) => observation.panel);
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
async function bootPublishedPage(dom, cacheToken) {
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
    document.body.dataset.panelRenderer = './panel.min.mjs';
    const appModuleUrl = pathToFileURL(path.resolve('www', 'app.min.js')).href + '?' + cacheToken;
    await import(appModuleUrl);
    await settle(30);
}
test.serial('the published page renders exactly one visible tab panel with its form content on load', async (t) => {
    const dom = installDom();
    await bootPublishedPage(dom, 'tabs-init');
    const observations = observePanels(document);
    t.is(observations.length, 5, 'all five tab panels must exist in the DOM once config has loaded');
    t.deepEqual(visiblePanelNames(observations), ['themes'], 'exactly the themes panel must be visible with bands configured');
    const active = observations.find((observation) => 'themes' === observation.panel);
    t.truthy(active, 'the themes panel must render');
    t.is(active?.sectionTitle, 'Themes', 'the visible panel must carry its own section title');
    t.true(true === active?.formPresent, 'the visible panel must contain its expected form content');
    for (const observation of observations) {
        if ('themes' !== observation.panel) {
            t.true(observation.hidden, `the ${observation.panel} panel must stay hidden while themes is active`);
        }
    }
    t.is(document.querySelectorAll('[data-tab]').length, 5, 'the five tab controls must render');
    const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
    t.is(activeTab?.getAttribute('data-tab'), 'themes', 'the themes tab must start selected');
});
test.serial('the published page moves the single visible panel with its form content on a tab transition', async (t) => {
    const dom = installDom();
    await bootPublishedPage(dom, 'tabs-move');
    const bandsTab = document.querySelector('#tab-bands');
    t.truthy(bandsTab, 'the bands tab control must render');
    bandsTab.click();
    await settle(30);
    const observations = observePanels(document);
    t.deepEqual(visiblePanelNames(observations), ['bands'], 'exactly the bands panel must be visible after the transition');
    const active = observations.find((observation) => 'bands' === observation.panel);
    t.truthy(active, 'the bands panel must render');
    t.is(active?.sectionTitle, 'Bands', 'the visible panel must carry its own section title');
    t.true(true === active?.formPresent, 'the visible panel must contain its expected form content');
    const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
    t.is(activeTab?.getAttribute('data-tab'), 'bands', 'the bands tab must become the selected one');
});
//# sourceMappingURL=panel-tabs-visibility.test.js.map