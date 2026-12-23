import test from 'ava';
import { AceStepClient, AceStepCppClient } from '#backend/acestep.js';
import { AudioClientFactory } from '#backend/audio-factory.js';
import { Failure, Rejection } from '#backend/failure.js';
import { MultipartParser } from '#backend/multipart.js';
test('parseMultipartMixed parses boundary from content-type', (t) => {
    const contentType = 'multipart/mixed; boundary=abc123';
    const body = Buffer.concat([
        Buffer.from('--abc123\r\nContent-Type: text/plain\r\n\r\n'),
        Buffer.from('Part 1'),
        Buffer.from('\r\n--abc123\r\nContent-Type: audio/mpeg\r\n\r\n'),
        Buffer.from([0xff, 0xfb]),
        Buffer.from('\r\n--abc123--')
    ]);
    const parts = MultipartParser.parseMixed(body, contentType);
    t.is(parts.length, 2);
    t.is(parts[0].data.toString(), 'Part 1');
    t.deepEqual(parts[1].data, Buffer.from([0xff, 0xfb]));
});
test('parseMultipartMixed extracts headers with lowercase keys', (t) => {
    const contentType = 'multipart/mixed; boundary=xyz';
    const body = Buffer.concat([
        Buffer.from('--xyz\r\nContent-Type: text/plain\r\nX-Custom: value\r\n\r\n'),
        Buffer.from('data'),
        Buffer.from('\r\n--xyz--')
    ]);
    const parts = MultipartParser.parseMixed(body, contentType);
    t.is(parts[0].headers['content-type'], 'text/plain');
    t.is(parts[0].headers['x-custom'], 'value');
});
test('parseMultipartMixed throws on missing boundary', (t) => {
    const contentType = 'multipart/mixed';
    const body = Buffer.from('data');
    const error = t.throws(() => MultipartParser.parseMixed(body, contentType));
    t.true(!!error);
});
test('parseMultipartMixed handles quoted boundary', (t) => {
    const contentType = 'multipart/mixed; boundary="quote-bound"';
    const body = Buffer.concat([
        Buffer.from('--quote-bound\r\nContent-Type: text/plain\r\n\r\n'),
        Buffer.from('data'),
        Buffer.from('\r\n--quote-bound--')
    ]);
    const parts = MultipartParser.parseMixed(body, contentType);
    t.is(parts.length, 1);
});
test('AudioClientFactory.create returns AceStepClient for acestep', (t) => {
    const config = {
        url: 'http://localhost:8001',
        apiKey: '',
        api: 'acestep',
        model: ''
    };
    const client = AudioClientFactory.create(config, async () => new Response());
    t.truthy(client);
    t.true('generate' in client);
});
test('AudioClientFactory.create returns AceStepCppClient for acestep.cpp', (t) => {
    const config = {
        url: 'http://localhost:8001',
        apiKey: '',
        api: 'acestep.cpp',
        model: ''
    };
    const client = AudioClientFactory.create(config, async () => new Response());
    t.truthy(client);
    t.true('generate' in client);
});
function makeQueuedFetch(queue) {
    const calls = [];
    let idx = 0;
    const fakeFetch = async (input, init) => {
        const entry = queue[idx++] ?? { jsonData: {} };
        const rawBody = init?.body;
        const bodyText = String(rawBody ?? '');
        let parsedBody = null;
        if ('' !== bodyText) {
            try {
                parsedBody = JSON.parse(bodyText);
            }
            catch {
                parsedBody = bodyText;
            }
        }
        calls.push({ url: String(input), headers: (init?.headers ?? {}), method: init?.method ?? 'GET', body: parsedBody });
        const ct = entry.contentType ?? 'application/json';
        const status = entry.status ?? ((false === entry.ok) ? 500 : 200);
        const body = (entry.bytes) ? entry.bytes : JSON.stringify(entry.jsonData ?? {});
        return new Response(body, { status, headers: { 'Content-Type': ct } });
    };
    return { fakeFetch: fakeFetch, calls };
}
const noopSleep = async (_ms) => { };
const nativeConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep', model: '' };
const cppConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep.cpp', model: '' };
const baseRequest = {
    prompt: 'dark pop. Title: "T"',
    lyrics: '[Instrumental]',
    vocalLanguage: 'en',
    audioDuration: 180,
    inferenceSteps: 8,
    seed: 12345
};
const fakeAudioBytes = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02]);
function queried(taskId, status, result = []) {
    return { jsonData: { code: 200, data: [{ task_id: 'another', status: 2, result: '[]' }, { task_id: taskId, status, result: JSON.stringify(result) }] } };
}
function nativeHappyQueue(audioBytes = fakeAudioBytes) {
    return [
        { jsonData: { code: 200, data: { task_id: 'task-1', status: 'queued' } } },
        queried('task-1', 0),
        queried('task-1', 1, [{ file: '/v1/audio?path=abc.mp3' }, { file: '/v1/audio?path=other.mp3' }]),
        { bytes: audioBytes, contentType: 'audio/mpeg' }
    ];
}
test('AceStepClient happy path resolves with downloaded bytes and one release_task call', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(nativeHappyQueue());
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    const result = await client.generate(baseRequest);
    t.true(result.equals(fakeAudioBytes));
    const releaseCount = calls.filter((c) => c.url.includes('release_task')).length;
    t.is(releaseCount, 1);
});
test('AceStepClient release_task body has required fields and the lyrics of the request', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(nativeHappyQueue());
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    await client.generate(baseRequest);
    const body = calls[0].body;
    t.is(body['vocal_language'], 'en');
    t.is(body['audio_duration'], 180);
    t.is(body['inference_steps'], 8);
    t.is(body['audio_format'], 'mp3');
    t.is(body['batch_size'], 1);
    t.is(body['thinking'], false);
    t.is(body['sample_mode'], false);
    t.is(body['use_format'], false);
    t.is(body['seed'], 12345);
    t.is(body['use_random_seed'], false);
    t.false('quality' in body);
    t.is(body['lyrics'], '[Instrumental]');
});
test('AceStepClient omits audio_duration when audioDuration is undefined', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(nativeHappyQueue());
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    const requestWithoutDuration = { ...baseRequest, audioDuration: undefined };
    await client.generate(requestWithoutDuration);
    const body = calls[0].body;
    t.false('audio_duration' in body);
    t.is(body['inference_steps'], 8);
});
test('AceStepClient follows the documented task API', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(nativeHappyQueue());
    const client = new AceStepClient({ ...nativeConfig, apiKey: 'k' }, fakeFetch, noopSleep);
    await client.generate(baseRequest);
    t.deepEqual(calls.map((call) => `${call.method} ${call.url.slice(nativeConfig.url.length)}`), ['POST /release_task', 'POST /query_result', 'POST /query_result', 'GET /v1/audio?path=abc.mp3']);
    t.deepEqual(calls[1].body, { task_id_list: ['task-1'] });
    t.true(calls.every((call) => 'Bearer k' === call.headers['Authorization']));
});
test('AceStepClient takes a failed task as a failure with the explanation of the server', async (t) => {
    const { fakeFetch } = makeQueuedFetch([
        { jsonData: { code: 200, data: { task_id: 'task-fail' } } },
        queried('task-fail', 2, [{ error: 'out of\nmemory' }])
    ]);
    const error = await t.throwsAsync(new AceStepClient(nativeConfig, fakeFetch, noopSleep).generate(baseRequest));
    t.false(error instanceof Rejection);
    t.is(Failure.describe(error), 'AceStep task failed: out of memory');
});
for (const [status, rejected] of [[400, true], [422, true], [401, false], [429, false], [500, false]]) {
    test(`AceStep clients answered ${status} on submission ${rejected ? 'reject the song' : 'fail'}`, async (t) => {
        for (const client of [AceStepClient, AceStepCppClient]) {
            const { fakeFetch } = makeQueuedFetch([{ status, jsonData: { detail: 'key secret-key refused' } }]);
            const error = await t.throwsAsync(new client({ ...nativeConfig, apiKey: 'secret-key' }, fakeFetch, noopSleep).generate(baseRequest));
            t.is(error instanceof Rejection, rejected);
            t.true(Failure.describe(error).endsWith(`answered ${status}: key *** refused`));
        }
    });
}
test('AceStep clients take an error while polling as a failure about the server', async (t) => {
    for (const client of [AceStepClient, AceStepCppClient]) {
        const { fakeFetch } = makeQueuedFetch([{ jsonData: { id: 'x', data: { task_id: 'x' } } }, { status: 400, jsonData: {} }]);
        const error = await t.throwsAsync(new client(nativeConfig, fakeFetch, noopSleep).generate(baseRequest));
        t.false(error instanceof Rejection);
    }
});
test('AceStep clients leave absent inference steps out of the request', async (t) => {
    for (const [client, queue] of [[AceStepClient, nativeHappyQueue()], [AceStepCppClient, cppHappyQueue()]]) {
        const { fakeFetch, calls } = makeQueuedFetch(queue);
        await new client(nativeConfig, fakeFetch, noopSleep).generate({ ...baseRequest, inferenceSteps: undefined });
        t.false('inference_steps' in calls[0].body);
    }
});
test('AceStepClient rejects with timeout error when polling never completes', async (t) => {
    const origDateNow = Date.now;
    let fakeTime = origDateNow();
    Date.now = () => fakeTime;
    try {
        const timeoutFetch = async (input, _init) => {
            const url = String(input);
            let jsonData;
            if (url.includes('release_task')) {
                jsonData = { data: { task_id: 'task-timeout' } };
            }
            else {
                jsonData = { data: [{ task_id: 'task-timeout', status: 0, result: '[]' }] };
            }
            return new Response(JSON.stringify(jsonData), { status: 200 });
        };
        const clockSleep = async (ms) => { fakeTime += ms; };
        const client = new AceStepClient(nativeConfig, timeoutFetch, clockSleep);
        const error = await t.throwsAsync(client.generate(baseRequest));
        t.true(!!error && error.message.toLowerCase().includes('timeout'));
    }
    finally {
        Date.now = origDateNow;
    }
});
function buildMultipartAudioBody(audioPart) {
    const boundary = 'testboundary1';
    const header = Buffer.from(`--${boundary}\r\nContent-Type: audio/mpeg\r\n\r\n`);
    const trailer = Buffer.from(`\r\n--${boundary}--`);
    return {
        body: Buffer.concat([header, audioPart, trailer]),
        contentType: `multipart/mixed; boundary=${boundary}`
    };
}
function cppHappyQueue(audioPart = fakeAudioBytes) {
    const { body, contentType } = buildMultipartAudioBody(audioPart);
    return [
        { jsonData: { id: 'job-1' } },
        { jsonData: { status: 'running' } },
        { jsonData: { status: 'done' } },
        { bytes: body, contentType }
    ];
}
test('AceStepCppClient synth body has caption, synth_batch_size, seed and the lyrics of the request', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    await client.generate(baseRequest);
    const body = calls[0].body;
    t.is(body['caption'], baseRequest.prompt);
    t.is(body['synth_batch_size'], 1);
    t.is(body['seed'], 12345);
    t.is(body['output_format'], 'mp3');
    t.false('quality' in body);
    t.is(body['lyrics'], '[Instrumental]');
});
test('AceStepCppClient sends quality when set', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    await client.generate({ ...baseRequest, quality: 3 });
    const body = calls[0].body;
    t.is(body['quality'], 3);
});
test('AceStepCppClient sends quality 0', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    await client.generate({ ...baseRequest, quality: 0 });
    const body = calls[0].body;
    t.is(body['quality'], 0);
});
test('AceStepCppClient omits duration when audioDuration is undefined', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    const requestWithoutDuration = { ...baseRequest, audioDuration: undefined };
    await client.generate(requestWithoutDuration);
    const body = calls[0].body;
    t.false('duration' in body);
    t.is(body['inference_steps'], 8);
});
test('AceStepCppClient happy path resolves with audio bytes from multipart body', async (t) => {
    const { fakeFetch } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    const result = await client.generate(baseRequest);
    t.true(result.equals(fakeAudioBytes));
});
test('AceStepCppClient takes a failed job as a failure', async (t) => {
    const queue = [
        { jsonData: { id: 'job-fail' } },
        { jsonData: { status: 'failed' } }
    ];
    const { fakeFetch } = makeQueuedFetch(queue);
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    const error = await t.throwsAsync(client.generate(baseRequest));
    t.true(!!error && error.message.includes('failed'));
    t.false(error instanceof Rejection);
});
test('AceStepClient omits vocal_language from payload when vocalLanguage is undefined', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(nativeHappyQueue());
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    const requestWithoutLanguage = { ...baseRequest, vocalLanguage: undefined };
    await client.generate(requestWithoutLanguage);
    const body = calls[0].body;
    t.false('vocal_language' in body);
});
test('AceStepClient includes vocal_language in payload when vocalLanguage is defined', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(nativeHappyQueue());
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    await client.generate(baseRequest);
    const body = calls[0].body;
    t.true('vocal_language' in body);
    t.is(body['vocal_language'], 'en');
});
test('AceStepCppClient omits vocal_language from payload when vocalLanguage is undefined', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    const requestWithoutLanguage = { ...baseRequest, vocalLanguage: undefined };
    await client.generate(requestWithoutLanguage);
    const body = calls[0].body;
    t.false('vocal_language' in body);
});
test('AceStepCppClient includes vocal_language in payload when vocalLanguage is defined', async (t) => {
    const { fakeFetch, calls } = makeQueuedFetch(cppHappyQueue());
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    await client.generate(baseRequest);
    const body = calls[0].body;
    t.true('vocal_language' in body);
    t.is(body['vocal_language'], 'en');
});
//# sourceMappingURL=acestep.test.js.map