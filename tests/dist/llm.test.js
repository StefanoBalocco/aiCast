import { readFileSync } from 'node:fs';
import test from 'ava';
import { Llm } from '#backend/llm.js';
import { textConfig } from './fixtures.js';
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
function chatCompletionResponse(content, finishReason = 'stop') {
    return new Response(JSON.stringify({
        id: 'x',
        object: 'chat.completion',
        created: 1,
        model: 'm',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finishReason }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
function responsesCompletionResponse(content) {
    return new Response(JSON.stringify({
        id: 'x',
        object: 'response',
        created_at: 1,
        model: 'm',
        output: [{
                id: 'o1',
                type: 'message',
                role: 'assistant',
                content: [{ type: 'output_text', text: content, annotations: [] }]
            }],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
function messagesResponse(content, stopReason = 'end_turn') {
    return new Response(JSON.stringify({
        id: 'x',
        type: 'message',
        role: 'assistant',
        model: 'm',
        content: [{ type: 'text', text: content }],
        stop_reason: stopReason,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
function recordFetch(captured, answer) {
    return async (input, init) => {
        const headers = {};
        new Headers(init?.headers).forEach((value, key) => {
            headers[key] = value;
        });
        captured.push({
            method: init?.method ?? 'GET',
            url: String(input),
            body: init?.body ? JSON.parse(init.body.toString()) : {},
            headers
        });
        return answer();
    };
}
async function captureLog(run) {
    const returnValue = [];
    const originalLog = console.log;
    console.log = (...args) => {
        returnValue.push(args.map(String).join(' ').replace(/^\[[^\]]+\] /, ''));
    };
    try {
        await run();
    }
    finally {
        console.log = originalLog;
    }
    return returnValue;
}
function errorResponse(status, message = 'refused') {
    return new Response(JSON.stringify({ error: { message } }), { status, headers: { 'Content-Type': 'application/json', 'retry-after-ms': '1' } });
}
function surfaceFetch(captured, chatStatus, responsesStatus = 200, content = 'Test Band') {
    return async (input, init) => {
        const chat = String(input).endsWith('/chat/completions');
        const status = chat ? chatStatus : responsesStatus;
        return recordFetch(captured, () => {
            let returnValue = errorResponse(status, chat ? 'no chat here' : 'no Responses here');
            if (200 === status) {
                returnValue = chat ? chatCompletionResponse(content) : responsesCompletionResponse(content);
            }
            return returnValue;
        })(input, init);
    };
}
function captureFetch(captured, content = 'Test Band') {
    return surfaceFetch(captured, 200, 200, content);
}
test('songFromResponse extracts title from TITLE line', (t) => {
    const response = 'TITLE: Ashes\n\n[verse]\nFalling down\n[chorus]\nAshes to ashes';
    const song = Llm.songFromResponse(response, true);
    t.is(song.title, 'Ashes');
});
test('songFromResponse extracts lyrics after TITLE when withLyrics is true', (t) => {
    const response = 'TITLE: Ashes\n\n[verse]\nFalling down';
    const song = Llm.songFromResponse(response, true);
    t.is(song.lyrics, '[verse]\nFalling down');
});
test('songFromResponse returns undefined lyrics when withLyrics is false', (t) => {
    const response = 'TITLE: Ashes\n\n[verse]\nFalling down';
    const song = Llm.songFromResponse(response, false);
    t.is(song.lyrics, undefined);
});
test('songFromResponse strips quotes from title', (t) => {
    const response = 'TITLE: "Ashes"\nmore content';
    const song = Llm.songFromResponse(response, false);
    t.is(song.title, 'Ashes');
});
test('songFromResponse throws when TITLE line missing', (t) => {
    const response = 'No title here\njust lyrics';
    const error = t.throws(() => Llm.songFromResponse(response, false));
    t.true(!!error);
});
test('songFromResponse throws when withLyrics true but no body', (t) => {
    const response = 'TITLE: Ashes';
    const error = t.throws(() => Llm.songFromResponse(response, true));
    t.true(!!error);
});
test('nameFromResponse returns non-empty string', (t) => {
    const result = Llm.nameFromResponse('Band Name');
    t.is(result, 'Band Name');
});
test('nameFromResponse throws on empty response', (t) => {
    const error = t.throws(() => Llm.nameFromResponse(''));
    t.true(!!error);
});
test('nameFromResponse strips whitespace', (t) => {
    const result = Llm.nameFromResponse('  Band Name  ');
    t.is(result, 'Band Name');
});
test('songFromResponse parses title with lazy regex stripping trailing spaces', (t) => {
    const response = 'TITLE: My Song   \n[verse]\nLyrics';
    const song = Llm.songFromResponse(response, true);
    t.is(song.title, 'My Song');
});
test('songFromResponse keeps the first TITLE line when several are present', (t) => {
    const response = 'TITLE: First Title\n\n[verse]\nFalling down\nTITLE: Second Title\nmore lyrics';
    const song = Llm.songFromResponse(response, true);
    t.is(song.title, 'First Title');
    t.is(song.lyrics, '[verse]\nFalling down\nTITLE: Second Title\nmore lyrics');
});
test('songFromResponse keeps the first TITLE line even when it is quoted', (t) => {
    const response = 'TITLE: "First Title"\nTITLE: Second Title';
    const song = Llm.songFromResponse(response, false);
    t.is(song.title, 'First Title');
});
test('nameFromResponse keeps the first non-empty line when explanatory lines follow', (t) => {
    const result = Llm.nameFromResponse('Band Name\n\nThe name evokes the neon haze of a late-night highway.\nMore explanation here.');
    t.is(result, 'Band Name');
});
test('Llm bandName requests chat completions with model, messages, and bearer key', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const captured = [];
    const client = new Llm(config, captureFetch(captured));
    const result = await client.bandName('dark pop', 'en');
    t.is(result, 'Test Band');
    t.is(captured.length, 1);
    t.is(captured[0].method, 'POST');
    t.is(captured[0].url, 'http://localhost:8080/api/v1/chat/completions');
    t.is(captured[0].body.model, 'gpt-4');
    const messages = captured[0].body.messages;
    t.is(messages.length, 2);
    t.is(messages[0].role, 'system');
    t.true(messages[0].content.includes('band namer'));
    t.is(messages[1].role, 'user');
    t.true(messages[1].content.includes('dark pop'));
    t.true(messages[1].content.includes('"en"'));
    t.is(captured[0].headers.authorization, 'Bearer test-key');
});
test('Llm normalizes trailing slashes so the URL has exactly one /chat/completions', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1///',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const captured = [];
    const client = new Llm(config, captureFetch(captured));
    await client.bandName('dark pop', 'en');
    t.is(captured[0].url, 'http://localhost:8080/api/v1/chat/completions');
    t.is(captured[0].url.split('/chat/completions').length - 1, 1);
});
test('Llm song sends lyrics instructions and theme in messages', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const captured = [];
    const client = new Llm(config, captureFetch(captured, 'TITLE: Test Song\n[verse]\nLyrics here'));
    const result = await client.song('dark pop', 'en', 'rain', 180);
    t.is(result.title, 'Test Song');
    t.is(captured.length, 1);
    const messages = captured[0].body.messages;
    t.true(messages[0].content.includes('Override the preceding title-only output format'));
    t.true(messages[0].content.includes('TITLE: <title>'));
    t.true(messages[1].content.includes('rain'));
    t.true(messages[1].content.includes('dark pop'));
});
test('Llm song without theme requests title only', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const captured = [];
    const client = new Llm(config, captureFetch(captured, 'TITLE: Test Song'));
    const result = await client.song('dark pop', 'en', undefined, 120);
    t.is(result.title, 'Test Song');
    t.is(result.lyrics, undefined);
    const messages = captured[0].body.messages;
    t.false(messages[0].content.includes('Override the preceding title-only output format'));
    t.true(messages[0].content.includes('TITLE: <title>'));
});
test('Llm sends no temperature by default', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const captured = [];
    const client = new Llm(config, captureFetch(captured));
    await client.bandName('dark pop', 'en');
    t.false('temperature' in captured[0].body);
});
test('Llm sends custom temperature', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4',
        temperature: 1.5
    };
    const captured = [];
    const client = new Llm(config, captureFetch(captured));
    await client.bandName('dark pop', 'en');
    t.is(captured[0].body.temperature, 1.5);
});
test('Llm makes three attempts on 500 and sanitizes the error to category and status', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'super-secret-key',
        model: 'gpt-4'
    };
    let attempts = 0;
    const failingFetch = async () => {
        attempts++;
        return errorResponse(500, 'boom 500');
    };
    const client = new Llm(config, failingFetch);
    const error = await t.throwsAsync(() => client.bandName('dark pop', 'en'));
    t.true(!!error);
    t.true(error.message.includes('invalid response'));
    t.true(error.message.includes('500'));
    t.false(error.message.includes('boom'));
    t.false(error.message.includes('super-secret-key'));
    t.is(attempts, 3);
});
test('Llm surfaces network failures as a safe category without raw details', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'super-secret-key',
        model: 'gpt-4'
    };
    const failingFetch = async () => {
        throw new TypeError('fetch failed: ECONNREFUSED 127.0.0.1:8080');
    };
    const client = new Llm(config, failingFetch);
    const error = await t.throwsAsync(() => client.bandName('dark pop', 'en'));
    t.true(!!error);
    t.true(error.message.includes('network'));
    t.false(error.message.includes('fetch failed'));
    t.false(error.message.includes('ECONNREFUSED'));
    t.false(error.message.includes('127.0.0.1'));
});
test('Llm classifies abort and timeout failures without raw details', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'super-secret-key',
        model: 'gpt-4'
    };
    const failingFetch = async () => {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    };
    const client = new Llm(config, failingFetch);
    const error = await t.throwsAsync(() => client.bandName('dark pop', 'en'));
    t.true(!!error);
    t.true(error.message.includes('timeout'));
    t.false(error.message.includes('aborted'));
});
test.serial('Llm names the model, the API and the service reason on failure', async (t) => {
    const config = textConfig({ apiKey: 'super-secret-key' }).services[0];
    const failingFetch = async () => errorResponse(403, 'no\n such\t model super-secret-key, super-secret-key');
    const lines = await captureLog(() => t.throwsAsync(() => new Llm(config, failingFetch).bandName('dark pop', 'en'), { message: 'LLM request failed: invalid response (status 403)' }));
    t.deepEqual(lines, [
        '[llm] request to gpt-4 (chat)',
        '[llm] gpt-4 failed: invalid response (status 403): no such model ***, ***'
    ]);
});
test.serial('Llm cuts the reason to 300 characters after hiding the key', async (t) => {
    const config = textConfig({ type: 'anthropic', apiKey: 'super-secret-key' }).services[0];
    const message = `${'x'.repeat(295)}super-secret-key${'y'.repeat(50)}`;
    const failingFetch = async () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    const lines = await captureLog(() => t.throwsAsync(() => new Llm(config, failingFetch).bandName('dark pop', 'en')));
    t.is(lines[lines.length - 1], `[llm] gpt-4 failed: invalid response (status 400): ${'x'.repeat(295)}***yy`);
});
test.serial('Llm describes a failure without a service reply by class and code', async (t) => {
    const failingFetch = async () => {
        throw Object.assign(new Error('secret-host refused'), { code: 'ECONNREFUSED' });
    };
    const lines = await captureLog(() => t.throwsAsync(() => new Llm(textConfig({ type: 'anthropic' }).services[0], failingFetch).bandName('dark pop', 'en')));
    t.is(lines[0], '[llm] request to gpt-4 (messages)');
    t.regex(lines[1], /^\[llm\] gpt-4 failed: network: /);
    t.is(lines.length, 2);
});
test.serial('Llm logs what the model wrote, and neither prompts nor key', async (t) => {
    const config = textConfig({ type: 'anthropic', apiKey: 'super-secret-key', model: ' claude\n x ', reasoningEffort: 'high' }).services[0];
    const replies = ['The\u0007 Band', ' Synth \n pop ', 'TITLE: Rain\n\n[Verse]\nDrops', 'TITLE: Fog'];
    const client = new Llm(config, recordFetch([], () => messagesResponse(replies.shift())));
    const lines = await captureLog(async () => {
        await client.bandName('secret style', 'en');
        await client.style('secret description', 'en');
        await client.song('secret style', 'en', 'secret theme', 60);
        await client.song('secret style', 'en', undefined, 60);
    });
    const request = '[llm] request to claude x (messages, thinking high)';
    t.deepEqual(lines, [
        request, '[llm] claude x wrote the band name "The Band"',
        request, '[llm] claude x wrote a style (9 chars)',
        request, '[llm] claude x wrote the song "Rain" (13 chars of lyrics)',
        request, '[llm] claude x wrote the song "Fog" (instrumental)'
    ]);
});
test.serial('Llm logs an unusable reply', async (t) => {
    const replies = [' ', ' ', 'no title', 'TITLE: Rain'];
    const client = new Llm(textConfig({ type: 'anthropic' }).services[0], recordFetch([], () => messagesResponse(replies.shift())));
    const lines = await captureLog(async () => {
        await t.throwsAsync(() => client.bandName('dark pop', 'en'));
        await t.throwsAsync(() => client.style('dark pop', 'en'));
        await t.throwsAsync(() => client.song('dark pop', 'en', undefined, 60));
        await t.throwsAsync(() => client.song('dark pop', 'en', 'rain', 60));
    });
    t.deepEqual(lines.filter((line) => !line.includes('request to')), [
        '[llm] gpt-4 gave an unusable reply: Empty response',
        '[llm] gpt-4 gave an unusable reply: Empty response',
        '[llm] gpt-4 gave an unusable reply: No TITLE line found in response',
        '[llm] gpt-4 gave an unusable reply: No lyrics body found in response'
    ]);
});
for (const [stopReason, finishReason] of [['max_tokens', 'length'], ['refusal', 'content-filter']]) {
    test.serial(`Llm logs a reply stopped early by ${finishReason}`, async (t) => {
        const client = new Llm(textConfig({ type: 'anthropic' }).services[0], recordFetch([], () => messagesResponse('Half Band', stopReason)));
        const lines = await captureLog(() => client.bandName('dark pop', 'en'));
        t.deepEqual(lines.slice(1), [`[llm] gpt-4 stopped early: ${finishReason}`, '[llm] gpt-4 wrote the band name "Half Band"']);
    });
}
test.serial('Llm writes each SDK warning as one line naming the model', async (t) => {
    const warn = globalThis.AI_SDK_LOG_WARNINGS;
    const lines = await captureLog(() => warn({ model: 'm\n1', warnings: [
            { type: 'unsupported', feature: 'temperature', details: 'too\nhigh' },
            { type: 'compatibility', feature: 'reasoning' },
            { type: 'deprecated', setting: 'old', message: 'use new' },
            { type: 'other', message: 'careful' }
        ] }));
    t.deepEqual(lines, [
        '[llm] m 1: temperature: too high',
        '[llm] m 1: reasoning: not supported',
        '[llm] m 1: old: use new',
        '[llm] m 1: careful'
    ]);
});
test('Llm style returns a normalized single-line result', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const captured = [];
    const capturingFetch = async (input, init) => {
        const headers = {};
        const rawHeaders = new Headers(init?.headers);
        rawHeaders.forEach((value, key) => {
            headers[key] = value;
        });
        captured.push({
            method: init?.method ?? 'GET',
            url: String(input),
            body: init?.body ? JSON.parse(init.body.toString()) : {},
            headers
        });
        return chatCompletionResponse('  Synthwave    neon   \n\n');
    };
    const client = new Llm(config, capturingFetch);
    const result = await client.style('synthwave with neon tones', 'en');
    t.is(result, 'Synthwave neon');
    const messages = captured[0].body.messages;
    t.true(messages[0].content.includes('single-line'));
    t.true(messages[1].content.includes('synthwave with neon tones'));
    t.true(messages[1].content.includes('"en"'));
});
test('Llm style throws Empty response on whitespace-only result', async (t) => {
    const config = {
        ...textConfig().services[0],
        url: 'http://localhost:8080/api/v1',
        apiKey: 'test-key',
        model: 'gpt-4'
    };
    const whitespaceFetch = async () => {
        return chatCompletionResponse(' \n\t  \n');
    };
    const client = new Llm(config, whitespaceFetch);
    const error = await t.throwsAsync(() => client.style('dark pop', 'en'));
    t.true(!!error);
    t.is(error.message, 'Empty response');
});
test.serial('Llm names the model and the level of a request, and sends the level', async (t) => {
    const captured = [];
    const client = new Llm(textConfig({ model: 'qwen3-8b', reasoningEffort: 'turbo' }).services[0], captureFetch(captured));
    const lines = await captureLog(() => client.bandName('dark pop', 'en'));
    t.is(captured[0].body.reasoning_effort, 'turbo');
    t.true(lines.includes('[llm] request to qwen3-8b (chat, thinking turbo)'), lines.join('\n'));
});
test.serial('Llm logs an SDK warning of a request with the name of the model', async (t) => {
    const client = new Llm(textConfig({ type: 'anthropic', model: 'qwen3-8b', temperature: 1.5 }).services[0], recordFetch([], () => messagesResponse('Test Band')));
    const lines = await captureLog(() => client.bandName('dark pop', 'en'));
    t.true(lines.some((line) => line.startsWith('[llm] qwen3-8b: temperature: ')), lines.join('\n'));
});
const surfaces = [
    { api: 'chat', chatStatus: 200 },
    { api: 'responses', chatStatus: 404 }
];
async function generationRequest(overrides, chatStatus = 200) {
    const captured = [];
    const client = new Llm(textConfig(overrides).services[0], surfaceFetch(captured, chatStatus));
    await client.bandName('dark pop', 'en');
    return captured[captured.length - 1];
}
for (const { api, chatStatus } of surfaces) {
    for (const level of ['high', 'turbo']) {
        test(`Llm sends the level "${level}" in the ${api} format`, async (t) => {
            const request = await generationRequest({ model: 'qwen3-8b', reasoningEffort: level }, chatStatus);
            if ('chat' === api) {
                t.is(request.body.reasoning_effort, level);
                t.false('reasoning' in request.body);
            }
            else {
                t.deepEqual(request.body.reasoning, { effort: level });
                t.false('reasoning_effort' in request.body);
            }
        });
    }
    test(`Llm sends system text and no temperature or level field on ${api}`, async (t) => {
        const request = await generationRequest({ model: 'qwen3-8b' }, chatStatus);
        t.false('reasoning_effort' in request.body);
        t.false('reasoning' in request.body);
        t.false('temperature' in request.body);
        const system = 'chat' === api ? request.body.messages[0].content : request.body.instructions;
        t.true(String(system).includes('band namer'));
    });
    test(`Llm sends no Authorization header on ${api} when apiKey is empty`, async (t) => {
        const request = await generationRequest({ apiKey: '' }, chatStatus);
        t.false('authorization' in request.headers);
    });
    test(`Llm identifies itself on ${api}`, async (t) => {
        const request = await generationRequest({}, chatStatus);
        t.true(request.headers['user-agent'].startsWith(`aiCast/${version}`), request.headers['user-agent']);
    });
}
async function messagesRequest(t, overrides) {
    const captured = [];
    const client = new Llm(textConfig({ type: 'anthropic', url: 'http://host/v1/', ...overrides }).services[0], recordFetch(captured, () => messagesResponse('Test Band')));
    t.is(await client.bandName('dark pop', 'en'), 'Test Band');
    return captured[0];
}
test('Llm calls an Anthropic compatible service on messages from the start', async (t) => {
    const captured = [];
    const config = textConfig({ type: 'anthropic', url: 'http://host/v1/', apiKey: 'key' }).services[0];
    const client = new Llm(config, recordFetch(captured, () => messagesResponse('Test Band')));
    t.is(client.resolvedApi, 'messages');
    t.is(await client.bandName('dark pop', 'en'), 'Test Band');
    t.is(captured.length, 1);
    t.is(captured[0].url, 'http://host/v1/messages');
    t.is(captured[0].headers['x-api-key'], 'key');
    t.false('authorization' in captured[0].headers);
    t.truthy(captured[0].headers['anthropic-version']);
    t.true(captured[0].headers['user-agent'].startsWith(`aiCast/${version}`));
    t.false('x-opencode-session' in captured[0].headers);
    t.true(JSON.stringify(captured[0].body.system).includes('band namer'));
    t.is(captured[0].body.max_tokens, 32000);
    t.false('temperature' in captured[0].body);
    t.false('thinking' in captured[0].body);
});
test('Llm sends no key header to an Anthropic compatible service when apiKey is empty', async (t) => {
    const request = await messagesRequest(t, { apiKey: '' });
    t.false('x-api-key' in request.headers);
});
test('Llm sends an Anthropic compatible service the temperature it sets', async (t) => {
    const request = await messagesRequest(t, { temperature: 0.8 });
    t.is(request.body.temperature, 0.8);
});
test('Llm sends the level as effort to a model that takes one', async (t) => {
    const request = await messagesRequest(t, { model: 'claude-opus-5-6', reasoningEffort: 'low' });
    t.is(request.body.output_config.effort, 'low');
});
test('Llm sends the level as a thinking setting to an unknown model', async (t) => {
    const low = await messagesRequest(t, { model: 'qwen3-8b', reasoningEffort: 'low' });
    const none = await messagesRequest(t, { model: 'qwen3-8b', reasoningEffort: 'none' });
    t.is(low.body.thinking.type, 'enabled');
    t.is(none.body.thinking.type, 'disabled');
});
const apis = [
    { api: 'chat', type: 'openai', fetch: (captured) => captureFetch(captured) },
    { api: 'responses', type: 'openai', fetch: (captured) => surfaceFetch(captured, 404) },
    { api: 'messages', type: 'anthropic', fetch: (captured) => recordFetch(captured, () => messagesResponse('Test Band')) }
];
for (const { api, type, fetch: fetchFor } of apis) {
    for (const sessionHeader of [true, false]) {
        test(`Llm ${sessionHeader ? 'sends a new' : 'sends no'} session header per request on ${api}`, async (t) => {
            const captured = [];
            const client = new Llm(textConfig({ type, sessionHeader }).services[0], fetchFor(captured));
            await client.bandName('dark pop', 'en');
            await client.bandName('synthwave', 'en');
            const sessions = captured.slice(-2).map((request) => request.headers['x-opencode-session']);
            t.is(client.resolvedApi, api);
            if (sessionHeader) {
                for (const session of sessions) {
                    t.regex(session, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
                }
                t.not(sessions[0], sessions[1]);
            }
            else {
                t.deepEqual(sessions, [undefined, undefined]);
            }
        });
    }
}
const chatUrl = 'http://localhost:8080/api/v1/chat/completions';
const responsesUrl = 'http://localhost:8080/api/v1/responses';
function client(fetchImpl) {
    return new Llm(textConfig({ apiKey: 'test-key' }).services[0], fetchImpl);
}
function urls(captured) {
    return captured.map((request) => request.url);
}
test('Llm settles on chat with a single request, the key going to the service address', async (t) => {
    const captured = [];
    const llm = client(surfaceFetch(captured, 200));
    t.is(llm.resolvedApi, undefined);
    t.is(await llm.bandName('dark pop', 'en'), 'Test Band');
    t.is(llm.resolvedApi, 'chat');
    t.deepEqual(urls(captured), [chatUrl]);
    t.is(captured[0].headers.authorization, 'Bearer test-key');
});
for (const status of [400, 404]) {
    test.serial(`Llm tries Responses when chat answers ${status}, and stays there`, async (t) => {
        const captured = [];
        const llm = client(surfaceFetch(captured, status));
        const lines = await captureLog(() => llm.bandName('dark pop', 'en'));
        t.is(llm.resolvedApi, 'responses');
        t.deepEqual(lines, [
            '[llm] request to gpt-4 (chat)',
            `[llm] gpt-4 refused on chat (status ${status}): no chat here, trying Responses`,
            '[llm] request to gpt-4 (responses)',
            '[llm] gpt-4 wrote the band name "Test Band"'
        ]);
        await llm.bandName('synthwave', 'en');
        t.deepEqual(urls(captured), [chatUrl, responsesUrl, responsesUrl]);
        for (const request of captured) {
            t.is(request.headers.authorization, 'Bearer test-key');
        }
    });
}
for (const [status, attempts] of [[401, 1], [403, 1], [429, 3], [500, 3]]) {
    test(`Llm stays on chat when chat answers ${status}`, async (t) => {
        const captured = [];
        const llm = client(surfaceFetch(captured, status));
        await t.throwsAsync(() => llm.bandName('dark pop', 'en'), { message: `LLM request failed: invalid response (status ${status})` });
        t.deepEqual(urls(captured), Array(attempts).fill(chatUrl));
        t.is(llm.resolvedApi, undefined);
    });
}
test('Llm makes three attempts, with the pauses of the SDK, when the connection fails', async (t) => {
    let attempts = 0;
    const llm = client(async () => {
        attempts++;
        throw new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') });
    });
    await t.throwsAsync(() => llm.bandName('dark pop', 'en'), { message: 'LLM request failed: network' });
    t.is(attempts, 3);
    t.is(llm.resolvedApi, undefined);
});
test.serial('Llm reports the chat status when both APIs refuse, and starts from chat again', async (t) => {
    const captured = [];
    const llm = client(surfaceFetch(captured, 400, 404));
    const lines = await captureLog(() => t.throwsAsync(() => llm.bandName('dark pop', 'en'), { message: 'LLM request failed: invalid response (status 400)' }));
    t.is(llm.resolvedApi, undefined);
    t.deepEqual(lines, [
        '[llm] request to gpt-4 (chat)',
        '[llm] gpt-4 refused on chat (status 400): no chat here, trying Responses',
        '[llm] request to gpt-4 (responses)',
        '[llm] gpt-4 failed: invalid response (status 404): no Responses here'
    ]);
    await t.throwsAsync(() => llm.bandName('synthwave', 'en'));
    t.deepEqual(urls(captured), [chatUrl, responsesUrl, chatUrl, responsesUrl]);
});
test('Llm makes one attempt on a 404 once chat has settled', async (t) => {
    const captured = [];
    let status = 200;
    const llm = client((input, init) => surfaceFetch(captured, status)(input, init));
    await llm.bandName('dark pop', 'en');
    status = 404;
    await t.throwsAsync(() => llm.bandName('synthwave', 'en'), { message: /status 404/ });
    t.deepEqual(urls(captured), [chatUrl, chatUrl]);
    t.is(llm.resolvedApi, 'chat');
});
for (const chatStatus of [200, 404]) {
    test(`Llm serves two concurrent first requests when chat answers ${chatStatus}`, async (t) => {
        const captured = [];
        const llm = client(surfaceFetch(captured, chatStatus));
        t.deepEqual(await Promise.all([llm.bandName('dark pop', 'en'), llm.bandName('synthwave', 'en')]), ['Test Band', 'Test Band']);
        t.is(llm.resolvedApi, 200 === chatStatus ? 'chat' : 'responses');
        t.is(captured.length, 200 === chatStatus ? 2 : 4);
    });
}
function reportingClient(captured, reasons, fetchImpl) {
    return new Llm(textConfig({ apiKey: 'test-key' }).services[0], fetchImpl(captured), (reason) => {
        reasons.push(reason);
    });
}
test('Llm reports a failed request once, with the text of the log line', async (t) => {
    const reasons = [];
    const llm = reportingClient([], reasons, (captured) => recordFetch(captured, () => errorResponse(500, 'key test-key is over quota')));
    await t.throwsAsync(() => llm.bandName('dark pop', 'en'), { message: 'LLM request failed: invalid response (status 500)' });
    t.deepEqual(reasons, ['invalid response (status 500): key *** is over quota']);
});
test('Llm reports once when both APIs refuse, with the last reason', async (t) => {
    const reasons = [];
    const llm = reportingClient([], reasons, (captured) => surfaceFetch(captured, 400, 404));
    await t.throwsAsync(() => llm.bandName('dark pop', 'en'));
    t.deepEqual(reasons, ['invalid response (status 404): no Responses here']);
});
test('Llm reports nothing for an answered request, a reply it cannot use included', async (t) => {
    const reasons = [];
    const llm = reportingClient([], reasons, (captured) => captureFetch(captured, 'no title'));
    await llm.bandName('dark pop', 'en');
    await t.throwsAsync(() => llm.song('dark pop', 'en', undefined, 60));
    t.deepEqual(reasons, []);
});
//# sourceMappingURL=llm.test.js.map