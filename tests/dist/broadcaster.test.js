import test from 'ava';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { IcyInjector, Broadcaster } from '#dist/broadcaster.js';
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
    t.is(broadcaster.current, null);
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
async function writeTempMp3(dir, name, frameCount) {
    const frame = makeMpegFrame();
    const parts = [];
    let cL1 = frameCount;
    for (let iL1 = 0; iL1 < cL1; iL1++) {
        parts.push(frame);
    }
    const filePath = path.join(dir, name);
    await fs.writeFile(filePath, Buffer.concat(parts));
    return filePath;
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
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-bc-'));
    try {
        const filePath = await writeTempMp3(tmpDir, 'song.mp3', 2);
        const frame = makeMpegFrame();
        const expectedBytes = Buffer.concat([frame, frame]);
        let callCount = 0;
        const provider = async () => {
            callCount++;
            if (1 === callCount) {
                return { filePath, meta: makeMeta('S1') };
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
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('Broadcaster play-loop wantsIcy listener receives metadata in output', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-bc-icy-'));
    try {
        const frameLen = Math.floor((144 * 64 * 1000) / 44100);
        const frameCount = Math.ceil(16000 / frameLen) + 2;
        const filePath = await writeTempMp3(tmpDir, 'song-icy.mp3', frameCount);
        let callCount = 0;
        const provider = async () => {
            callCount++;
            if (1 === callCount) {
                return { filePath, meta: makeMeta('IcyTitle') };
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
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('Broadcaster current is non-null during playback and null after', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-bc-cur-'));
    try {
        const filePath = await writeTempMp3(tmpDir, 'song-cur.mp3', 2);
        let callCount = 0;
        const provider = async () => {
            callCount++;
            if (1 === callCount) {
                return { filePath, meta: makeMeta('CurTest') };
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
        t.true(currentsDuring.every((c) => null !== c));
        t.is(broadcaster.current, null);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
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
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-bc-ord-'));
    try {
        const frame = makeMpegFrame();
        const file1 = await writeTempMp3(tmpDir, 'song1.mp3', 1);
        const file2 = await writeTempMp3(tmpDir, 'song2.mp3', 2);
        let callCount = 0;
        const provider = async () => {
            callCount++;
            if (1 === callCount) {
                return { filePath: file1, meta: makeMeta('Song1') };
            }
            if (2 === callCount) {
                return { filePath: file2, meta: makeMeta('Song2') };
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
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
//# sourceMappingURL=broadcaster.test.js.map