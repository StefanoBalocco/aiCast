import test from 'ava';
import { IcyInjector, Broadcaster } from '#backend/broadcaster.js';
test('IcyInjector.push() inserts metadata after metaint bytes', (t) => {
    const injector = new IcyInjector(8);
    const chunk = Buffer.alloc(20);
    chunk.fill(0xFF);
    const result = injector.push(chunk, 'Test Song');
    t.true(0 < result.length);
    t.true(result.length > chunk.length);
});
test('IcyInjector.push() includes title in metadata block', (t) => {
    const injector = new IcyInjector(8);
    const chunk = Buffer.alloc(20);
    chunk.fill(0xAA);
    const result = injector.push(chunk, "Test Title");
    const metaStr = result.toString('latin1');
    t.true(metaStr.includes('StreamTitle='));
    t.true(metaStr.includes('Test Title'));
});
test('IcyInjector byte-exact positioning with metaint 8 and 20-byte chunk', (t) => {
    const injector = new IcyInjector(8);
    const chunk = Buffer.alloc(20);
    for (let iL1 = 0; iL1 < 20; iL1++) {
        chunk[iL1] = iL1;
    }
    const result = injector.push(chunk, 'TestTitle');
    for (let iL1 = 0; iL1 < 8; iL1++) {
        t.is(result[iL1], iL1);
    }
    const metaLen1 = result[8];
    t.true(metaLen1 > 0);
    const metaEndPos = 8 + 1 + (metaLen1 * 16);
    for (let iL1 = 0; iL1 < 8 && metaEndPos + iL1 < result.length; iL1++) {
        t.is(result[metaEndPos + iL1], 8 + iL1);
    }
});
test('IcyInjector counter persists across two pushes', (t) => {
    const injector = new IcyInjector(8);
    const chunk1 = Buffer.alloc(10);
    chunk1.fill(0xFF);
    const result1 = injector.push(chunk1, 'Title1');
    const chunk2 = Buffer.alloc(10);
    chunk2.fill(0xAA);
    const result2 = injector.push(chunk2, 'Title2');
    t.true(result1.length > chunk1.length);
    t.true(result2.length > chunk2.length);
});
test('Broadcaster initializes without error', async (t) => {
    let callCount = 0;
    const provider = async () => {
        callCount++;
        return undefined;
    };
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async () => { }
    };
    const broadcaster = new Broadcaster(deps);
    t.is(broadcaster.listeners, 0);
    t.is(broadcaster.onAir, false);
    t.is(broadcaster.current, undefined);
});
test('Broadcaster.addListener() increments listener count', async (t) => {
    const provider = async () => {
        return undefined;
    };
    let changeCount = 0;
    const deps = {
        provider,
        onListenersChange: (count) => { changeCount = count; },
        sleep: async () => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe1 = broadcaster.addListener(() => { }, false);
    t.is(broadcaster.listeners, 1);
    t.is(changeCount, 1);
    const unsubscribe2 = broadcaster.addListener(() => { }, false);
    t.is(broadcaster.listeners, 2);
    t.is(changeCount, 2);
    unsubscribe1();
    t.is(broadcaster.listeners, 1);
    t.is(changeCount, 1);
    unsubscribe2();
    t.is(broadcaster.listeners, 0);
    t.is(changeCount, 0);
});
function makeMpegFrame() {
    const byte2 = (5 << 4) | (0 << 2) | (0 << 1);
    const header = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 64 * 1000) / 44100);
    return Buffer.concat([header, Buffer.alloc(frameLen - 4)]);
}
function makeAudio(frameCount) {
    return Buffer.concat(Array.from({ length: frameCount }, makeMpegFrame));
}
function makeMeta(title) {
    return { prompt: 'test', bandName: 'B', title, index: 1, bandKey: 'sk', themeKey: 'lk', position: 0 };
}
function waitForChunks(count) {
    const chunks = [];
    let resolve = () => { };
    const done = new Promise((res) => { resolve = res; });
    const collect = (chunk) => {
        chunks.push(chunk);
        if (chunks.length >= count) {
            resolve(chunks);
        }
    };
    return { collect, done };
}
test('Broadcaster play-loop sends exact frame bytes to plain listener', async (t) => {
    const audio = makeAudio(2);
    const frame = makeMpegFrame();
    const expectedBytes = Buffer.concat([frame, frame]);
    let callCount = 0;
    const provider = async () => {
        callCount++;
        if (1 === callCount) {
            return { audio, meta: makeMeta('S1') };
        }
        return undefined;
    };
    const { collect, done } = waitForChunks(2);
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collect, false);
    const received = await done;
    unsubscribe();
    const totalReceived = Buffer.concat(received);
    t.true(totalReceived.equals(expectedBytes));
});
test('Broadcaster play-loop wantsIcy listener receives metadata in output', async (t) => {
    const frameLen = Math.floor((144 * 64 * 1000) / 44100);
    const frameCount = Math.ceil(16000 / frameLen) + 2;
    const audio = makeAudio(frameCount);
    let callCount = 0;
    const provider = async () => {
        callCount++;
        if (1 === callCount) {
            return { audio, meta: makeMeta('IcyTitle') };
        }
        return undefined;
    };
    const { collect, done } = waitForChunks(frameCount);
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collect, true);
    const received = await done;
    unsubscribe();
    const combined = Buffer.concat(received).toString('latin1');
    t.true(combined.includes('StreamTitle='));
    t.true(combined.includes('IcyTitle'));
});
test('Broadcaster play-loop strips a leading ID3v2 tag and sends exact frame bytes', async (t) => {
    const frame = makeMpegFrame();
    const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02]);
    const tagPayload = Buffer.alloc(2, 0x00);
    const audio = Buffer.concat([id3Header, tagPayload, frame, frame]);
    let callCount = 0;
    const provider = async () => {
        callCount++;
        if (1 === callCount) {
            return { audio, meta: makeMeta('Id3Song') };
        }
        return undefined;
    };
    const { collect, done } = waitForChunks(2);
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collect, false);
    const received = await done;
    unsubscribe();
    const totalReceived = Buffer.concat(received);
    t.true(totalReceived.equals(Buffer.concat([frame, frame])), 'listeners must receive only the frames, never the ID3 tag');
});
test('Broadcaster play-loop drops the trailing frame when garbage follows the last complete frame', async (t) => {
    const frame = makeMpegFrame();
    const garbage = Buffer.concat([Buffer.from('TAG'), Buffer.alloc(125)]);
    const audio = Buffer.concat([frame, frame, frame, garbage]);
    let callCount = 0;
    const provider = async () => {
        callCount++;
        if (1 === callCount) {
            return { audio, meta: makeMeta('TrailSong') };
        }
        return undefined;
    };
    const { collect, done } = waitForChunks(2);
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collect, false);
    const received = await done;
    const deadline = Date.now() + 5000;
    while (broadcaster.current && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 2));
    }
    unsubscribe();
    t.is(received.length, 2, 'exactly N-1 frames must be sent when trailing garbage follows N complete frames');
    const totalReceived = Buffer.concat(received);
    t.true(totalReceived.equals(Buffer.concat([frame, frame])), 'the sent frames must be the leading complete frames only');
});
test('Broadcaster current is set during playback and undefined after', async (t) => {
    const audio = makeAudio(2);
    let callCount = 0;
    const provider = async () => {
        callCount++;
        if (1 === callCount) {
            return { audio, meta: makeMeta('CurTest') };
        }
        return undefined;
    };
    const currentsDuring = [];
    const { collect: collectRaw, done } = waitForChunks(2);
    const collector = (chunk) => {
        currentsDuring.push(broadcaster.current);
        collectRaw(chunk);
    };
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collector, false);
    await done;
    unsubscribe();
    await new Promise((resolve) => setTimeout(resolve, 10));
    t.true(currentsDuring.every((c) => !!c));
    t.is(broadcaster.current, undefined);
});
test('Broadcaster provider never called when there are zero listeners', async (t) => {
    let providerCallCount = 0;
    const provider = async () => {
        providerCallCount++;
        return undefined;
    };
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    void broadcaster;
    await new Promise((resolve) => setTimeout(resolve, 20));
    t.is(providerCallCount, 0);
});
test('Broadcaster unsubscribe decrements listeners and fires onListenersChange', (t) => {
    let lastCount = -1;
    const deps = {
        provider: async () => undefined,
        onListenersChange: (count) => { lastCount = count; },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsub = broadcaster.addListener(() => { }, false);
    t.is(broadcaster.listeners, 1);
    t.is(lastCount, 1);
    unsub();
    t.is(broadcaster.listeners, 0);
    t.is(lastCount, 0);
});
test('Broadcaster plays two queued songs in order', async (t) => {
    const frame = makeMpegFrame();
    const file1 = makeAudio(1);
    const file2 = makeAudio(2);
    let callCount = 0;
    const provider = async () => {
        callCount++;
        if (1 === callCount) {
            return { audio: file1, meta: makeMeta('Song1') };
        }
        if (2 === callCount) {
            return { audio: file2, meta: makeMeta('Song2') };
        }
        return undefined;
    };
    const { collect, done } = waitForChunks(3);
    const deps = {
        provider,
        onListenersChange: () => { },
        sleep: async (_ms) => { }
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collect, false);
    const received = await done;
    unsubscribe();
    t.is(received.length, 3);
    t.true(received[0].equals(frame));
    t.true(received[1].equals(frame));
    t.true(received[2].equals(frame));
    t.true(2 <= callCount);
});
test('Broadcaster delays next-song selection until transition and observes a mid-playback override', async (t) => {
    const file1 = makeAudio(90);
    const file2 = makeAudio(2);
    let override;
    let providerCallCount = 0;
    let secondCallSawOverride = false;
    const provider = async () => {
        providerCallCount++;
        if (1 === providerCallCount) {
            return { audio: file1, meta: makeMeta('Song1') };
        }
        if (2 === providerCallCount) {
            secondCallSawOverride = !!override;
            if (override) {
                return { audio: file2, meta: makeMeta('Song2') };
            }
        }
        return undefined;
    };
    let pausedResolve = () => { };
    const paused = new Promise((resolve) => { pausedResolve = resolve; });
    let releaseResolve = () => { };
    const release = new Promise((resolve) => { releaseResolve = resolve; });
    let sleepCallCount = 0;
    const sleep = async (_ms) => {
        sleepCallCount++;
        if (1 === sleepCallCount) {
            pausedResolve();
            await release;
        }
    };
    const { collect, done } = waitForChunks(92);
    const deps = {
        provider,
        onListenersChange: () => { },
        now: () => 0,
        sleep
    };
    const broadcaster = new Broadcaster(deps);
    const unsubscribe = broadcaster.addListener(collect, false);
    await paused;
    t.is(providerCallCount, 1);
    override = { bandKey: 'sk', themeKey: 'lk' };
    releaseResolve();
    const received = await done;
    unsubscribe();
    t.true(secondCallSawOverride);
    t.is(received.length, 92);
});
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function until(condition) {
    const deadline = Date.now() + 9000;
    while (!condition() && Date.now() < deadline) {
        await delay(2);
    }
}
function waiting(during = () => { }) {
    let calls = 0;
    const songs = [];
    const chunks = [];
    const broadcaster = new Broadcaster({
        provider: async () => {
            calls++;
            const song = songs.shift();
            during(broadcaster);
            await delay(1);
            return song;
        },
        onListenersChange: () => { }
    });
    return { broadcaster, calls: () => calls, songs, chunks, listen: () => broadcaster.addListener((chunk) => { chunks.push(chunk); }, false) };
}
test('Broadcaster with no song asks once and waits', async (t) => {
    const current = waiting();
    const unsubscribe = current.listen();
    await delay(300);
    t.is(current.calls(), 1);
    unsubscribe();
});
test('Broadcaster.kick() starts the playback of a new song', async (t) => {
    const current = waiting();
    const unsubscribe = current.listen();
    await delay(20);
    current.songs.push({ audio: makeAudio(2), meta: makeMeta('Kicked') });
    current.broadcaster.kick();
    await until(() => 3 === current.calls());
    t.is(current.chunks.length, 2);
    t.is(current.calls(), 3);
    unsubscribe();
});
test('Broadcaster keeps a kick that arrives while the provider is asked', async (t) => {
    let kicked = false;
    const current = waiting((broadcaster) => {
        if (!kicked) {
            kicked = true;
            broadcaster.kick();
        }
    });
    const unsubscribe = current.listen();
    await until(() => 2 === current.calls());
    await delay(20);
    t.is(current.calls(), 2);
    unsubscribe();
});
test('Broadcaster ends the wait with its last listener and starts again with a new one', async (t) => {
    const current = waiting();
    const first = current.listen();
    await delay(20);
    first();
    await delay(20);
    t.is(current.calls(), 1);
    const second = current.listen();
    await delay(20);
    t.is(current.calls(), 2);
    second();
});
const songFrames = 120;
const songMs = songFrames * 1152 / 44.1;
function paced(available) {
    const clock = { ms: 0 };
    const atPause = { run: () => { } };
    const starts = [];
    const sentAtPause = [];
    let sent = 0;
    const { promise: finished, resolve: finish } = Promise.withResolvers();
    const broadcaster = new Broadcaster({
        provider: async () => {
            clock.ms += 300;
            const ready = available.shift();
            if (undefined === ready) {
                finish();
            }
            return ready ? { audio: makeAudio(songFrames), meta: makeMeta('Paced') } : undefined;
        },
        onListenersChange: () => { },
        onSongStart: () => { starts.push(clock.ms); },
        now: () => clock.ms,
        sleep: async (ms) => {
            sentAtPause.push(sent);
            atPause.run();
            clock.ms += ms;
        }
    });
    broadcaster.addListener(() => { sent++; }, false);
    return { broadcaster, clock, atPause, starts, sentAtPause, finished };
}
test('Broadcaster stays two seconds ahead of the sound, song after song', async (t) => {
    const current = paced(Array.from({ length: 20 }, () => true));
    await current.finished;
    t.is(current.starts.length, 20);
    const leads = current.starts.map((start, n) => 300 + n * songMs - start);
    t.true(leads.slice(1).every((lead) => 1 > Math.abs(lead - 1700)), `the lead at each start, less the 300 ms of the provider: ${leads.map(Math.round).join(', ')}`);
});
test('Broadcaster starts the clock again after a silence', async (t) => {
    const current = paced([true, false, true]);
    await delay(20);
    const pauses = current.sentAtPause.length;
    current.clock.ms += 60000;
    current.broadcaster.kick();
    await current.finished;
    t.is(current.sentAtPause[pauses] - songFrames, Math.floor(2000 * 44.1 / 1152) + 1);
});
test('Broadcaster gives a new listener the sound the others still have ahead', async (t) => {
    const current = paced([true, true]);
    const joins = [];
    const expected = [];
    current.atPause.run = () => {
        let received = 0;
        current.broadcaster.addListener(() => { received++; }, false)();
        joins.push(received);
        expected.push(current.sentAtPause[current.sentAtPause.length - 1] - Math.floor((current.clock.ms - 300) * songFrames / songMs));
    };
    await current.finished;
    t.true(100 < joins.length);
    t.deepEqual(joins, expected);
});
test('Broadcaster gives a listener that comes back the rest of the sound, on the same clock', async (t) => {
    const clock = { ms: 0 };
    const { promise: ended, resolve: end } = Promise.withResolvers();
    const songs = [{ audio: makeAudio(40), meta: makeMeta('First') }, { audio: makeAudio(songFrames), meta: makeMeta('Second') }];
    const pauses = [];
    let received = 0;
    const broadcaster = new Broadcaster({
        provider: async () => songs.shift(),
        onListenersChange: () => { },
        now: () => clock.ms,
        sleep: async (ms) => {
            pauses.push(received);
            clock.ms += ms;
            end();
        }
    });
    broadcaster.addListener(() => { }, false)();
    await delay(20);
    clock.ms = 20.5 * songMs / songFrames;
    broadcaster.addListener(() => { received++; }, false);
    t.is(received, 20);
    await ended;
    t.is(pauses[0], Math.floor((2000 + 20.5 * songMs / songFrames) * songFrames / songMs) + 1 - 20);
});
//# sourceMappingURL=broadcaster.test.js.map