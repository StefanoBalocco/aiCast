import test from 'ava';
import { Scheduler } from '#dist/scheduler.js';
import { Keys } from '#dist/keys.js';
test('activeSlots filters disabled themes', (t) => {
    const sk = Keys.bandKey('test', 'en');
    const config = {
        stationName: 'test',
        listen: { host: '127.0.0.1', port: 8008 },
        dataDir: './data',
        bands: [{ prompt: 'test', language: 'en', bandName: '', comment: '' }],
        themes: [
            { band: sk, prompt: 'rain', enabled: true },
            { band: sk, prompt: 'love', enabled: false },
            { band: sk, enabled: true }
        ],
        audio: { url: '', apiKey: '', api: 'acestep' },
        text: { url: '', apiKey: '', model: '' },
        generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
    };
    const slots = Scheduler.activeSlots(config);
    t.is(slots.length, 2);
    t.is(slots[0].prompt, 'rain');
    t.is(slots[1].prompt, undefined);
});
test('activeSlots preserves order', (t) => {
    const sk = Keys.bandKey('test', 'en');
    const config = {
        stationName: 'test',
        listen: { host: '127.0.0.1', port: 8008 },
        dataDir: './data',
        bands: [{ prompt: 'test', language: 'en', bandName: '', comment: '' }],
        themes: [
            { band: sk, prompt: 'a', enabled: true },
            { band: sk, prompt: 'b', enabled: true },
            { band: sk, prompt: 'c', enabled: true }
        ],
        audio: { url: '', apiKey: '', api: 'acestep' },
        text: { url: '', apiKey: '', model: '' },
        generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
    };
    const slots = Scheduler.activeSlots(config);
    t.is(slots.length, 3);
    t.is(slots[0].prompt, 'a');
    t.is(slots[1].prompt, 'b');
    t.is(slots[2].prompt, 'c');
});
test('activeSlots exposes bandKey and themeKey', (t) => {
    const sk = Keys.bandKey('test', 'en');
    const config = {
        stationName: 'test',
        listen: { host: '127.0.0.1', port: 8008 },
        dataDir: './data',
        bands: [{ prompt: 'test', language: 'en', bandName: '', comment: '' }],
        themes: [
            { band: sk, prompt: 'rain', enabled: true }
        ],
        audio: { url: '', apiKey: '', api: 'acestep' },
        text: { url: '', apiKey: '', model: '' },
        generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
    };
    const slots = Scheduler.activeSlots(config);
    t.is(slots[0].bandKey, sk);
    t.is(slots[0].themeKey, Keys.themeKey('rain'));
});
test('startAfterCursor returns 0 for no cursor', (t) => {
    const slots = [{ bandKey: 'a', themeKey: 'key', prompt: 'test', audioDuration: undefined }];
    const pos = Scheduler.startAfterCursor(slots, undefined);
    t.is(pos, 0);
});
test('startAfterCursor returns 0 for empty slots', (t) => {
    const slots = [];
    const pos = Scheduler.startAfterCursor(slots, { bandKey: 'a', themeKey: 'k', position: 0 });
    t.is(pos, 0);
});
test('startAfterCursor returns position+1 for matching bandKey and themeKey', (t) => {
    const tKey1 = Keys.themeKey('rain');
    const tKey2 = Keys.themeKey('love');
    const tKey3 = 'instrumental';
    const slots = [
        { bandKey: 'a', themeKey: tKey1, prompt: 'rain', audioDuration: undefined },
        { bandKey: 'a', themeKey: tKey2, prompt: 'love', audioDuration: undefined },
        { bandKey: 'a', themeKey: tKey3, prompt: undefined, audioDuration: undefined }
    ];
    const pos = Scheduler.startAfterCursor(slots, { bandKey: 'a', themeKey: tKey2, position: 10 });
    t.is(pos, 2);
});
test('startAfterCursor returns position+1 for matching bandKey and instrumental themeKey', (t) => {
    const tKey1 = Keys.themeKey('rain');
    const tKey2 = 'instrumental';
    const slots = [
        { bandKey: 'a', themeKey: tKey1, prompt: 'rain', audioDuration: undefined },
        { bandKey: 'a', themeKey: tKey2, prompt: undefined, audioDuration: undefined }
    ];
    const pos = Scheduler.startAfterCursor(slots, { bandKey: 'a', themeKey: tKey2, position: 10 });
    t.is(pos, 2);
});
test('startAfterCursor returns position+1 when identity not found', (t) => {
    const slots = [
        { bandKey: 'a', themeKey: 'k1', prompt: 'rain', audioDuration: undefined },
        { bandKey: 'b', themeKey: 'k2', prompt: 'love', audioDuration: undefined }
    ];
    const pos = Scheduler.startAfterCursor(slots, { bandKey: 'a', themeKey: 'missing', position: 5 });
    t.is(pos, 6);
});
test('activeSlots carries per-theme audioDuration and leaves others undefined', (t) => {
    const sk = Keys.bandKey('test', 'en');
    const config = {
        stationName: 'test',
        listen: { host: '127.0.0.1', port: 8008 },
        dataDir: './data',
        bands: [{ prompt: 'test', language: 'en', bandName: '', comment: '' }],
        themes: [
            { band: sk, prompt: 'rain', enabled: true, audioDuration: 90 },
            { band: sk, prompt: 'love', enabled: true }
        ],
        audio: { url: '', apiKey: '', api: 'acestep' },
        text: { url: '', apiKey: '', model: '' },
        generation: { audioDuration: 180, inferenceSteps: 8, quality: 2, lookahead: 1 }
    };
    const slots = Scheduler.activeSlots(config);
    t.is(slots[0].audioDuration, 90);
    t.is(slots[1].audioDuration, undefined);
});
//# sourceMappingURL=scheduler.test.js.map