import test from 'ava';
import { JSDOM } from 'jsdom';
import { recordTimers, settle, stubPopover } from './fixtures.js';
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
const instrumentalConfigPayload = {
    ...configPayload,
    themes: [{ band: 'abc', prompt: '', enabled: true }]
};
const bootRequests = [
    { url: '/api/status', method: 'GET', body: null },
    { url: '/api/config', method: 'GET', body: null }
];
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
async function bootPanel(query, config) {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    globalThis.setInterval = intervalStub;
    const fetchLog = [];
    const popover = stubPopover(globalThis.window);
    globalThis.fetch = async (input, init) => {
        const url = 'string' === typeof input ? input : input.toString();
        const body = 'string' === typeof init?.body ? init.body : null;
        fetchLog.push({ url: url, method: init?.method ?? 'GET', body: body });
        let returnValue;
        if (url.endsWith('/api/config')) {
            returnValue = new Response(JSON.stringify(config), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else if (url.endsWith('/api/status')) {
            returnValue = new Response(JSON.stringify(statusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else if (url.endsWith('/api/reset') || url.endsWith('/api/totalplays/reset')) {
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
    return { dom: dom, fetchLog: fetchLog, popover: popover };
}
const poll = { url: '/api/status', method: 'GET', body: null };
const cases = [
    {
        name: 'removeBand',
        action: 'removeBand',
        config: configPayload,
        text: 'Remove this band and all its themes?',
        answer: 'Remove',
        sent: [],
        left: [0, 0]
    },
    {
        name: 'resetTheme',
        action: 'resetTheme',
        config: configPayload,
        text: 'Reset play counter for "rain"?',
        answer: 'Reset',
        sent: [{ url: '/api/reset', method: 'POST', body: '{"band":"abc","theme":"rain"}' }, poll],
        left: [1, 1]
    },
    {
        name: 'resetTheme instrumental',
        action: 'resetTheme',
        config: instrumentalConfigPayload,
        text: 'Reset play counter for "[instrumental]"?',
        answer: 'Reset',
        sent: [{ url: '/api/reset', method: 'POST', body: '{"band":"abc","theme":""}' }, poll],
        left: [1, 1]
    },
    {
        name: 'resetAll',
        action: 'resetAll',
        config: configPayload,
        text: 'Reset all play counters?',
        answer: 'Reset',
        sent: [{ url: '/api/reset', method: 'POST', body: '{}' }, poll],
        left: [1, 1]
    },
    {
        name: 'resetTotalPlays',
        action: 'resetTotalPlays',
        config: configPayload,
        text: 'Reset songs played counter?',
        answer: 'Reset',
        sent: [{ url: '/api/totalplays/reset', method: 'POST', body: '{}' }, poll],
        left: [1, 1]
    }
];
async function press(dom, selector) {
    const returnValue = dom.window.document.querySelector(selector);
    returnValue.click();
    await settle();
    return returnValue;
}
function content(dom, selector) {
    return dom.window.document.querySelector(selector)?.textContent;
}
function rows(dom) {
    return [dom.window.document.querySelectorAll('[data-collection="bands"] [data-idx]').length, dom.window.document.querySelectorAll('[data-collection="themes"] [data-idx]').length];
}
for (const entry of cases) {
    test.serial(entry.name + ' asks beside its button and runs on the answer alone', async (t) => {
        const savedGlobals = captureGlobals();
        try {
            const boot = await bootPanel('question-' + encodeURIComponent(entry.name), entry.config);
            const question = boot.dom.window.document.querySelector('#question');
            const button = await press(boot.dom, `[data-action="${entry.action}"]`);
            t.truthy(question, 'the question element must render');
            t.is(boot.popover.shown, question, 'the question must be open');
            t.is(boot.popover.source, button, 'the question must be anchored to the pressed button');
            t.is(content(boot.dom, '#question-text'), entry.text);
            t.is(content(boot.dom, '[data-action="answerYes"]'), entry.answer);
            t.deepEqual(boot.fetchLog, bootRequests, 'an open question must send nothing');
            t.deepEqual(rows(boot.dom), [1, 1], 'an open question must remove nothing');
            await press(boot.dom, '#question [popovertargetaction="hide"]');
            t.is(boot.popover.shown, null, 'Cancel must close the question');
            t.deepEqual(boot.fetchLog, bootRequests, 'Cancel must send nothing');
            t.deepEqual(rows(boot.dom), [1, 1], 'Cancel must remove nothing');
            await press(boot.dom, `[data-action="${entry.action}"]`);
            await press(boot.dom, '[data-action="answerYes"]');
            t.is(boot.popover.shown, null, 'the answer must close the question');
            t.deepEqual(boot.fetchLog, [...bootRequests, ...entry.sent]);
            t.deepEqual(rows(boot.dom), entry.left);
            t.is(boot.dom.window.document.querySelector('#tab-bands')?.classList.contains('unsaved'), 0 === entry.left[0], 'a removal must mark its tab');
        }
        finally {
            restoreGlobals(savedGlobals);
        }
    });
}
test.serial('a second question replaces the first one', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const boot = await bootPanel('question-replaced', configPayload);
        await press(boot.dom, '[data-action="removeBand"]');
        const second = await press(boot.dom, '[data-action="resetTotalPlays"]');
        t.is(boot.popover.source, second, 'the question must move to the second button');
        t.is(content(boot.dom, '#question-text'), 'Reset songs played counter?');
        await press(boot.dom, '[data-action="answerYes"]');
        t.deepEqual(boot.fetchLog, [...bootRequests, { url: '/api/totalplays/reset', method: 'POST', body: '{}' }, poll]);
        t.deepEqual(rows(boot.dom), [1, 1], 'the first action must stay unrun');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
test.serial('an open question stays in place while the copy feedback appears', async (t) => {
    const savedGlobals = captureGlobals();
    const stopTimers = recordTimers();
    try {
        const boot = await bootPanel('question-feedback', configPayload);
        await press(boot.dom, '[data-action="resetAll"]');
        const question = boot.dom.window.document.querySelector('#question');
        const removed = [];
        new boot.dom.window.MutationObserver((records) => {
            removed.push(...records.flatMap((record) => Array.from(record.removedNodes)));
        }).observe(boot.dom.window.document.body, { childList: true, subtree: true });
        await press(boot.dom, '[data-action="copyStream"]');
        t.truthy(content(boot.dom, '.copy-feedback'), 'the feedback must show');
        t.false(removed.includes(question), 'the question must stay in the page');
    }
    finally {
        stopTimers();
        restoreGlobals(savedGlobals);
    }
});
//# sourceMappingURL=reset-confirm.test.js.map