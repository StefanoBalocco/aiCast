import test from 'ava';
import { MultipartParser, AudioClientFactory, AceStepClient, AceStepCppClient } from '#dist/acestep.js';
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
    t.true(null !== error);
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
        api: 'acestep'
    };
    const client = AudioClientFactory.create(config, async () => new Response());
    t.truthy(client);
    t.true('generate' in client);
});
test('AudioClientFactory.create returns AceStepCppClient for acestep.cpp', (t) => {
    const config = {
        url: 'http://localhost:8001',
        apiKey: '',
        api: 'acestep.cpp'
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
        const bodyText = (null !== rawBody && undefined !== rawBody) ? String(rawBody) : '';
        let parsedBody = null;
        if ('' !== bodyText) {
            try {
                parsedBody = JSON.parse(bodyText);
            }
            catch {
                parsedBody = bodyText;
            }
        }
        calls.push({ url: String(input), method: init?.method ?? 'GET', body: parsedBody });
        const ct = entry.contentType ?? 'application/json';
        const status = (false === entry.ok) ? 500 : 200;
        const body = (entry.bytes !== undefined) ? entry.bytes : JSON.stringify(entry.jsonData ?? {});
        return new Response(body, { status, headers: { 'Content-Type': ct } });
    };
    return { fakeFetch: fakeFetch, calls };
}
const noopSleep = async (_ms) => { };
const nativeConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep' };
const cppConfig = { url: 'http://localhost:8001', apiKey: '', api: 'acestep.cpp' };
const baseRequest = {
    prompt: 'dark pop. Title: "T"',
    lyrics: undefined,
    vocalLanguage: 'en',
    audioDuration: 180,
    inferenceSteps: 8,
    seed: 12345
};
const fakeAudioBytes = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0x01, 0x02]);
function nativeHappyQueue(audioBytes = fakeAudioBytes) {
    return [
        { jsonData: { data: { task_id: 'task-1' } } },
        { jsonData: { code: 0 } },
        { jsonData: { code: 1, data: { file: '/v1/audio?path=abc.mp3' } } },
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
test('AceStepClient release_task body has required fields and lyrics [inst] when lyrics undefined', async (t) => {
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
    t.is(body['lyrics'], '[inst]');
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
test('AceStepClient rejects when status code 2 returned', async (t) => {
    const queue = [
        { jsonData: { data: { task_id: 'task-fail' } } },
        { jsonData: { code: 2, error: 'internal error' } }
    ];
    const { fakeFetch } = makeQueuedFetch(queue);
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    const error = await t.throwsAsync(client.generate(baseRequest));
    t.true(null !== error && error.message.includes('AceStep task failed'));
});
test('AceStepClient parses result data when delivered as a JSON string', async (t) => {
    const queue = [
        { jsonData: { data: { task_id: 'task-str' } } },
        { jsonData: { code: 1, data: '{"file":"/v1/audio?path=strparsed.mp3"}' } },
        { bytes: fakeAudioBytes, contentType: 'audio/mpeg' }
    ];
    const { fakeFetch } = makeQueuedFetch(queue);
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    const result = await client.generate(baseRequest);
    t.true(result.equals(fakeAudioBytes));
});
test('AceStepClient appends file field to base URL as-is for download', async (t) => {
    const filePath = '/v1/audio?path=abc.mp3';
    const queue = [
        { jsonData: { data: { task_id: 'task-url' } } },
        { jsonData: { code: 1, data: { file: filePath } } },
        { bytes: fakeAudioBytes, contentType: 'audio/mpeg' }
    ];
    const { fakeFetch, calls } = makeQueuedFetch(queue);
    const client = new AceStepClient(nativeConfig, fakeFetch, noopSleep);
    await client.generate(baseRequest);
    const downloadCall = calls.find((c) => c.url.includes('/v1/audio'));
    t.truthy(downloadCall);
    t.is(downloadCall?.url, nativeConfig.url + filePath);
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
                jsonData = { code: 0 };
            }
            return new Response(JSON.stringify(jsonData), { status: 200 });
        };
        const clockSleep = async (ms) => { fakeTime += ms; };
        const client = new AceStepClient(nativeConfig, timeoutFetch, clockSleep);
        const error = await t.throwsAsync(client.generate(baseRequest));
        t.true(null !== error && error.message.toLowerCase().includes('timeout'));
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
test('AceStepCppClient synth body has caption, synth_batch_size, seed and Instrumental lyrics when undefined', async (t) => {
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
    t.not(body['lyrics'], '');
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
test('AceStepCppClient rejects when job status is failed', async (t) => {
    const queue = [
        { jsonData: { id: 'job-fail' } },
        { jsonData: { status: 'failed' } }
    ];
    const { fakeFetch } = makeQueuedFetch(queue);
    const client = new AceStepCppClient(cppConfig, fakeFetch, noopSleep);
    const error = await t.throwsAsync(client.generate(baseRequest));
    t.true(null !== error && error.message.includes('failed'));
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