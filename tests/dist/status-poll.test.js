import test from 'ava';
import { JSDOM } from 'jsdom';
import { settle, stubPopover } from './fixtures.js';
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
const statusErrorPayload = { error: 'status unavailable' };
const zeroStatusPayload = {
    onAir: true,
    listeners: 0,
    current: { bandKey: 'abc', themeKey: 'rain', bandName: 'Band A', title: 'Rain Song', index: 0, position: 0 },
    readyCount: 0,
    generating: false,
    totalPlays: 0,
    textApi: 'chat',
    textErrors: [],
    themeErrors: [],
    counts: [
        { bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [{ name: 'rain', plays: 0, enabled: true, live: true, next: false, nextForced: false }] }
    ]
};
const numericInvalidCases = [
    {
        field: 'listeners',
        title: 'a 200 status body with a negative listener count replaces the live display with the off-air defaults',
        buildBody: (base) => JSON.stringify({ ...base, listeners: -1 })
    },
    {
        field: 'readyCount',
        title: 'a 200 status body with a fractional ready count replaces the live display with the off-air defaults',
        buildBody: (base) => JSON.stringify({ ...base, readyCount: 2.5 })
    },
    {
        field: 'totalPlays',
        title: 'a 200 status body with a total play counter beyond the safe integer range replaces the live display with the off-air defaults',
        buildBody: (base) => JSON.stringify({ ...base, totalPlays: Number.MAX_SAFE_INTEGER + 1 })
    },
    {
        field: 'current-index',
        title: 'a 200 status body with an infinite current song index replaces the live display with the off-air defaults',
        buildBody: (base) => JSON.stringify({ ...base, current: { ...base.current, index: -1 } }).replace('"index":-1', '"index":1e999')
    },
    {
        field: 'current-position',
        title: 'a 200 status body with a fractional current song position replaces the live display with the off-air defaults',
        buildBody: (base) => JSON.stringify({ ...base, current: { ...base.current, position: 1.5 } })
    },
    {
        field: 'slot-plays',
        title: 'a 200 status body with a slot play counter beyond the safe integer range replaces the live display with the off-air defaults',
        buildBody: (base) => JSON.stringify({ ...base, counts: [{ ...base.counts[0], slots: [{ ...base.counts[0].slots[0], plays: Number.MAX_SAFE_INTEGER + 1 }] }] })
    }
];
const intervalStub = (() => 0);
const renderCounter = { count: 0 };
let myopieRenderOriginal = null;
function installRenderCounter(myopieClass) {
    if (!myopieRenderOriginal) {
        myopieRenderOriginal = myopieClass.prototype.render;
        myopieClass.prototype.render = function () {
            renderCounter.count++;
            return myopieRenderOriginal.call(this);
        };
    }
}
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
async function bootPanel(query, failureMode = '500', fetchOverride) {
    const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title>aiCast</title></head><body><main id="app"></main></body></html>', { url: 'http://localhost:8008/' });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.Node = dom.window.Node;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.Element = dom.window.Element;
    globalThis.location = dom.window.location;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true, writable: true });
    globalThis.setInterval = intervalStub;
    stubPopover(globalThis.window);
    const fetchLog = [];
    globalThis.fetch = fetchOverride ? fetchOverride : async (input, init) => {
        const url = 'string' === typeof input ? input : input.toString();
        fetchLog.push({ url: url, method: init?.method ?? 'GET' });
        let returnValue;
        if (url.endsWith('/api/config')) {
            returnValue = new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        else if (url.endsWith('/api/status')) {
            if (2 > fetchLog.filter((call) => call.url.endsWith('/api/status')).length) {
                const bootPayload = 'zero' === failureMode ? zeroStatusPayload : statusPayload;
                returnValue = new Response(JSON.stringify(bootPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if ('reject' === failureMode) {
                throw new Error('status fetch rejected');
            }
            else if ('malformed' === failureMode) {
                returnValue = new Response('<!doctype html><html><body>gateway junk</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
            }
            else if ('empty' === failureMode) {
                returnValue = new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if ('invalid-current' === failureMode) {
                const invalidCurrent = { ...statusPayload, current: { bandKey: 'abc', themeKey: 'rain' } };
                returnValue = new Response(JSON.stringify(invalidCurrent), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if ('invalid-count' === failureMode) {
                const invalidCount = {
                    ...statusPayload,
                    counts: [
                        { bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [{ name: 'rain', plays: 5, enabled: true, live: true, next: false }] }
                    ]
                };
                returnValue = new Response(JSON.stringify(invalidCount), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if ('invalid-text-error' === failureMode) {
                returnValue = new Response(JSON.stringify({ ...statusPayload, textErrors: [{ service: 'a' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if ('object' === typeof failureMode) {
                returnValue = new Response(failureMode.buildBody(statusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if ('zero' === failureMode) {
                returnValue = new Response(JSON.stringify(zeroStatusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else {
                returnValue = new Response(JSON.stringify(statusErrorPayload), { status: 500, headers: { 'Content-Type': 'application/json' } });
            }
        }
        else {
            returnValue = new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return returnValue;
    };
    const MyopieClass = (await import('@stefanobalocco/myopie.js')).default;
    MyopieClass.t = dom.window.document;
    installRenderCounter(MyopieClass);
    await import('#frontend/app.js?' + query);
    await settle();
    renderCounter.count = 0;
    return { dom: dom, fetchLog: fetchLog };
}
function resetAll(doc, button) {
    button.click();
    renderCounter.count = 0;
    doc.querySelector('[data-action="answerYes"]').click();
}
test.serial('a 500 status poll replaces the live display with the off-air defaults', async (t) => {
    const savedGlobals = captureGlobals();
    const savedConsoleError = console.error;
    const errorLog = [];
    console.error = (...args) => {
        errorLog.push(args);
    };
    try {
        const boot = await bootPanel('status-poll-500');
        const doc = boot.dom.window.document;
        t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the boot poll must render the live air state first');
        t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp on', 'the boot poll must light the lamp');
        t.is(doc.querySelector('.listener-count')?.textContent, '2', 'the boot poll must render the live listener count');
        const resetAllBtn = doc.querySelector('[data-action="resetAll"]');
        t.truthy(resetAllBtn, 'the reset-all button must render');
        if (resetAllBtn) {
            resetAll(doc, resetAllBtn);
        }
        await settle();
        t.true(boot.fetchLog.some((call) => call.url.endsWith('/api/reset') && 'POST' === call.method), 'the confirmed reset must post its mutation');
        const statusPolls = boot.fetchLog.filter((call) => call.url.endsWith('/api/status')).length;
        t.true(2 <= statusPolls, 'a second status poll must have run after the reset');
        t.is(doc.querySelector('.air-state')?.textContent, 'Off air', 'the failed poll must replace the live text with the off-air default');
        t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp', 'the failed poll must turn the lamp off');
        t.is(doc.querySelector('.listener-count')?.textContent, '0', 'the failed poll must reset the listener display to the default');
        t.true(!doc.querySelector('progress'), 'the failed poll must hide the ready progress again');
        t.is(errorLog.length, 1, 'the failed non-OK poll must log its failure exactly once while installing the off-air defaults');
        t.is(renderCounter.count, 1, 'the failed poll must render the recovered view exactly once');
    }
    finally {
        console.error = savedConsoleError;
        restoreGlobals(savedGlobals);
    }
});
function segValues(doc) {
    return Array.from(doc.querySelectorAll('.seg-value')).map((el) => el.textContent);
}
function assertFailedPollDefaults(t, doc, errorLog, failureLabel) {
    t.is(doc.querySelector('.air-state')?.textContent, 'Off air', 'the ' + failureLabel + ' must replace the live text with the off-air default');
    t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp', 'the ' + failureLabel + ' must turn the lamp off');
    t.is(doc.querySelector('.listener-count')?.textContent, '0', 'the ' + failureLabel + ' must reset the listener display to the default');
    t.true(!doc.querySelector('progress'), 'the ' + failureLabel + ' must hide the ready progress again');
    t.false(segValues(doc).includes('Band A'), 'the ' + failureLabel + ' must clear the stale band name');
    t.false(segValues(doc).includes('Rain Song'), 'the ' + failureLabel + ' must clear the stale song title');
    t.is(errorLog.length, 1, 'the ' + failureLabel + ' must be handled by the catch path and logged exactly once');
    t.is(renderCounter.count, 1, 'the ' + failureLabel + ' must render the recovered view exactly once');
}
function testFailedPollReplacesLiveDisplay(id, title, failureMode) {
    test.serial(title, async (t) => {
        const savedGlobals = captureGlobals();
        const savedConsoleError = console.error;
        const errorLog = [];
        const failureLabel = 'string' === typeof failureMode ? failureMode : 'numeric-' + failureMode.field;
        console.error = (...args) => {
            errorLog.push(args);
        };
        try {
            const boot = await bootPanel(id, failureMode);
            const doc = boot.dom.window.document;
            t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the boot poll must render the live air state first');
            t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp on', 'the boot poll must light the lamp');
            t.is(doc.querySelector('.listener-count')?.textContent, '2', 'the boot poll must render the live listener count');
            t.true(segValues(doc).includes('Band A'), 'the boot poll must render the live band name');
            t.true(segValues(doc).includes('Rain Song'), 'the boot poll must render the live song title');
            const resetAllBtn = doc.querySelector('[data-action="resetAll"]');
            t.truthy(resetAllBtn, 'the reset-all button must render');
            if (resetAllBtn) {
                resetAll(doc, resetAllBtn);
            }
            await settle();
            t.true(boot.fetchLog.some((call) => call.url.endsWith('/api/reset') && 'POST' === call.method), 'the confirmed reset must post its mutation');
            const statusPolls = boot.fetchLog.filter((call) => call.url.endsWith('/api/status')).length;
            t.true(2 <= statusPolls, 'a second status poll must have run after the reset');
            assertFailedPollDefaults(t, doc, errorLog, failureLabel + ' status failure');
        }
        finally {
            console.error = savedConsoleError;
            restoreGlobals(savedGlobals);
        }
    });
}
testFailedPollReplacesLiveDisplay('status-poll-reject', 'a rejected status fetch replaces the live display with the off-air defaults', 'reject');
testFailedPollReplacesLiveDisplay('status-poll-malformed', 'a malformed 200 status body replaces the live display with the off-air defaults', 'malformed');
testFailedPollReplacesLiveDisplay('status-poll-empty', 'a schema-invalid 200 status body replaces the live display with the off-air defaults', 'empty');
testFailedPollReplacesLiveDisplay('status-poll-invalid-current', 'a 200 status body with a partial nested current replaces the live display with the off-air defaults', 'invalid-current');
testFailedPollReplacesLiveDisplay('status-poll-invalid-count', 'a 200 status body with a count slot missing required fields replaces the live display with the off-air defaults', 'invalid-count');
testFailedPollReplacesLiveDisplay('status-poll-invalid-text-error', 'a 200 status body with a text error lacking its reason replaces the live display with the off-air defaults', 'invalid-text-error');
for (const numericCase of numericInvalidCases) {
    testFailedPollReplacesLiveDisplay('status-poll-invalid-' + numericCase.field, numericCase.title, numericCase);
}
test.serial('a stale slow successful poll must not override a newer failed poll', async (t) => {
    const savedGlobals = captureGlobals();
    const savedConsoleError = console.error;
    const errorLog = [];
    console.error = (...args) => {
        errorLog.push(args);
    };
    try {
        let releasePollA;
        const pollAGate = new Promise((resolve) => {
            releasePollA = resolve;
        });
        let statusCalls = 0;
        const racingFetch = async (input, _init) => {
            const url = 'string' === typeof input ? input : input.toString();
            let returnValue;
            if (url.endsWith('/api/config')) {
                returnValue = new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if (url.endsWith('/api/reset')) {
                returnValue = new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if (url.endsWith('/api/status')) {
                statusCalls++;
                if (2 === statusCalls) {
                    await pollAGate;
                    returnValue = new Response(JSON.stringify(statusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
                }
                else if (2 < statusCalls) {
                    throw new Error('status fetch rejected');
                }
                else {
                    returnValue = new Response(JSON.stringify(statusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
                }
            }
            else {
                returnValue = new Response('{}', { status: 404 });
            }
            return returnValue;
        };
        const boot = await bootPanel('status-poll-stale-race', '500', racingFetch);
        const doc = boot.dom.window.document;
        t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the boot poll must render the live air state first');
        t.true(segValues(doc).includes('Band A'), 'the boot poll must render the live band name');
        const resetAllBtn = doc.querySelector('[data-action="resetAll"]');
        t.truthy(resetAllBtn, 'the reset-all button must render');
        if (resetAllBtn) {
            resetAll(doc, resetAllBtn);
        }
        await settle();
        t.is(statusCalls, 2, 'the first reset must have started the slow poll A');
        if (resetAllBtn) {
            resetAll(doc, resetAllBtn);
        }
        await settle();
        t.is(statusCalls, 3, 'the second reset must have started the failed poll B');
        t.is(doc.querySelector('.song-index')?.textContent, '1', 'the failed poll B must install its derived off-air play index');
        releasePollA?.();
        await settle();
        t.is(doc.querySelector('.song-index')?.textContent, '1', 'the stale poll A must not refresh the play index from its stale payload');
        t.is(doc.querySelector('.air-state')?.textContent, 'Off air', 'the stale poll A must not resurrect the live air state');
        t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp', 'the stale poll A must not light the lamp again');
        t.is(doc.querySelector('.listener-count')?.textContent, '0', 'the stale poll A must not restore the live listener count');
        t.true(!doc.querySelector('progress'), 'the stale poll A must not reveal the ready progress again');
        t.false(segValues(doc).includes('Band A'), 'the stale poll A must not restore the band name');
        t.false(segValues(doc).includes('Rain Song'), 'the stale poll A must not restore the song title');
        t.is(errorLog.length, 1, 'only the winning failed poll may log its failure');
        t.is(renderCounter.count, 1, 'only the winning failed poll may render');
    }
    finally {
        console.error = savedConsoleError;
        restoreGlobals(savedGlobals);
    }
});
test.serial('a stale rejected poll must not disturb a newer successful poll live state', async (t) => {
    const savedGlobals = captureGlobals();
    const savedConsoleError = console.error;
    const errorLog = [];
    console.error = (...args) => {
        errorLog.push(args);
    };
    try {
        let releasePollA;
        const pollAGate = new Promise((resolve) => {
            releasePollA = resolve;
        });
        const freshLivePayload = {
            ...statusPayload,
            listeners: 7,
            current: { bandKey: 'abc', themeKey: 'rain', bandName: 'Band B', title: 'New Song', index: 0, position: 0 },
            totalPlays: 9,
            counts: [
                { bandKey: 'abc', style: 'dark pop', name: 'Band A', language: 'en', slots: [{ name: 'rain', plays: 8, enabled: true, live: true, next: false, nextForced: false }] }
            ]
        };
        let statusCalls = 0;
        const racingFetch = async (input, _init) => {
            const url = 'string' === typeof input ? input : input.toString();
            let returnValue;
            if (url.endsWith('/api/config')) {
                returnValue = new Response(JSON.stringify(configPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if (url.endsWith('/api/reset')) {
                returnValue = new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            else if (url.endsWith('/api/status')) {
                statusCalls++;
                if (2 === statusCalls) {
                    await pollAGate;
                    throw new Error('status fetch rejected');
                }
                else if (2 < statusCalls) {
                    returnValue = new Response(JSON.stringify(freshLivePayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
                }
                else {
                    returnValue = new Response(JSON.stringify(statusPayload), { status: 200, headers: { 'Content-Type': 'application/json' } });
                }
            }
            else {
                returnValue = new Response('{}', { status: 404 });
            }
            return returnValue;
        };
        const boot = await bootPanel('status-poll-inverse-race', '500', racingFetch);
        const doc = boot.dom.window.document;
        t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the boot poll must render the live air state first');
        const resetAllBtn = doc.querySelector('[data-action="resetAll"]');
        t.truthy(resetAllBtn, 'the reset-all button must render');
        if (resetAllBtn) {
            resetAll(doc, resetAllBtn);
        }
        await settle();
        t.is(statusCalls, 2, 'the first reset must have started the slow rejecting poll A');
        if (resetAllBtn) {
            resetAll(doc, resetAllBtn);
        }
        await settle();
        t.is(statusCalls, 3, 'the second reset must have started the successful poll B');
        t.is(doc.querySelector('.listener-count')?.textContent, '7', 'poll B must render its live listener count');
        t.true(segValues(doc).includes('Band B'), 'poll B must render its live band name');
        t.true(segValues(doc).includes('New Song'), 'poll B must render its live song title');
        t.is(doc.querySelector('.song-index')?.textContent, '9', 'poll B must refresh the count-derived play index');
        const rendersAfterB = renderCounter.count;
        t.is(errorLog.length, 0, 'no poll may have logged a failure yet');
        releasePollA?.();
        await settle();
        t.is(doc.querySelector('.song-index')?.textContent, '9', 'the stale rejected poll A must not refresh the play index from its failed fetch');
        t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the stale rejected poll A must not replace the live state with the off-air defaults');
        t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp on', 'the stale rejected poll A must not turn the lamp off');
        t.is(doc.querySelector('.listener-count')?.textContent, '7', 'the stale rejected poll A must not disturb the live listener count');
        t.true(segValues(doc).includes('Band B'), 'the stale rejected poll A must not clear the live band name');
        t.true(segValues(doc).includes('New Song'), 'the stale rejected poll A must not clear the live song title');
        t.is(statusCalls, 3, 'the stale rejected poll A must not trigger any additional status fetch');
        t.is(errorLog.length, 0, 'the stale rejected poll A must not log its failure');
        t.is(renderCounter.count, rendersAfterB, 'the stale rejected poll A must not render');
    }
    finally {
        console.error = savedConsoleError;
        restoreGlobals(savedGlobals);
    }
});
test.serial('a status payload of all-zero counts stays live and keeps the zero display values', async (t) => {
    const savedGlobals = captureGlobals();
    try {
        const boot = await bootPanel('status-poll-zero', 'zero');
        const doc = boot.dom.window.document;
        t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the all-zero status must render as live');
        t.is(doc.querySelector('.lamp')?.getAttribute('class'), 'lamp on', 'the all-zero status must light the lamp');
        t.is(doc.querySelector('.listener-count')?.textContent, '0', 'the all-zero status must keep the zero listener count');
        t.true(segValues(doc).includes('Band A'), 'the all-zero status must keep the band name');
        t.true(segValues(doc).includes('Rain Song'), 'the all-zero status must keep the song title');
        const resetAllBtn = doc.querySelector('[data-action="resetAll"]');
        t.truthy(resetAllBtn, 'the reset-all button must render');
        if (resetAllBtn) {
            resetAll(doc, resetAllBtn);
        }
        await settle();
        const statusPolls = boot.fetchLog.filter((call) => call.url.endsWith('/api/status')).length;
        t.true(2 <= statusPolls, 'a second status poll must have run after the reset');
        t.is(doc.querySelector('.air-state')?.textContent, 'Live', 'the second all-zero status must stay live');
        t.is(doc.querySelector('.listener-count')?.textContent, '0', 'the second all-zero status must keep the zero listener count');
        t.is(renderCounter.count, 1, 'the accepted all-zero poll must render exactly once');
    }
    finally {
        restoreGlobals(savedGlobals);
    }
});
//# sourceMappingURL=status-poll.test.js.map