import test from 'ava';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Generator } from '#dist/generator.js';
import { ConfigStore } from '#dist/config.js';
import { StateStore } from '#dist/state.js';
import { Library } from '#dist/library.js';
import { Mp3 } from '#dist/mp3.js';
import MP3Tag from 'mp3tag.js';
import { Keys } from '#dist/keys.js';
test('Generator initializes without error', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-'));
    try {
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        const library = new Library(path.join(tempDir, 'library'));
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners: () => false,
            onSongReady: () => { }
        };
        const generator = new Generator(deps);
        t.is(generator.generating, false);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator.readyCount() returns 0 with empty library', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-'));
    try {
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        const library = new Library(path.join(tempDir, 'library'));
        await configStore.load();
        await stateStore.load();
        await fs.mkdir(path.join(tempDir, 'library'), { recursive: true });
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners: () => false,
            onSongReady: () => { }
        };
        const generator = new Generator(deps);
        const count = await generator.readyCount();
        t.is(count, 0);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator.kick() returns immediately when already generating', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-'));
    try {
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        const library = new Library(path.join(tempDir, 'library'));
        await configStore.load();
        await stateStore.load();
        await fs.mkdir(path.join(tempDir, 'library'), { recursive: true });
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [{ band: sk, prompt: 'rain', enabled: true }];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        let listenersActive = true;
        let generationCanProceed = false;
        const fakeLlmClient = {
            bandName: async () => 'Fake Band',
            song: async () => ({ title: 'Fake Song', lyrics: undefined })
        };
        const fakeAudioClient = {
            generate: async () => {
                if (!generationCanProceed) {
                    await new Promise(resolve => {
                        const interval = setInterval(() => {
                            if (generationCanProceed) {
                                clearInterval(interval);
                                resolve(undefined);
                            }
                        }, 1);
                    });
                }
                return Buffer.from([]);
            }
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners: () => listenersActive,
            onSongReady: () => { },
            sleep: async () => { },
            llmFactory: () => fakeLlmClient,
            audioFactory: () => fakeAudioClient
        };
        const generator = new Generator(deps);
        generator.kick();
        t.is(generator.generating, true);
        await new Promise(resolve => setTimeout(resolve, 5));
        generator.kick();
        t.is(generator.generating, true);
        generationCanProceed = true;
        await new Promise(resolve => setTimeout(resolve, 10));
        listenersActive = false;
        await new Promise(resolve => {
            const interval = setInterval(() => {
                if (!generator.generating) {
                    clearInterval(interval);
                    resolve(undefined);
                }
            }, 1);
        });
        t.is(generator.generating, false);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
function makeValidMpegFrame() {
    const byte2 = (5 << 4) | (0 << 2) | (0 << 1);
    const header = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 160 * 1000) / 44100);
    return Buffer.concat([header, Buffer.alloc(frameLen - 4)]);
}
function waitForIdle(generator) {
    return new Promise((resolve, reject) => {
        const deadline = Date.now() + 5000;
        const tick = () => {
            if (!generator.generating && !generator.audioQueue.running) {
                resolve();
            }
            else if (Date.now() > deadline) {
                reject(new Error('Generator did not become idle within 5 s'));
            }
            else {
                setTimeout(tick, 2);
            }
        };
        tick();
    });
}
test('Generator kick creates mp3 and txt with correct ID3 tags', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-pipe-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true },
            { band: sk, prompt: '', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        await stateStore.setLastPlayedIndex(sk, 'instrumental', 1);
        const library = new Library(libDir);
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: undefined === theme ? undefined : '[verse]\nla'
            })
        };
        const fakeAudio = {
            generate: async () => {
                const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x10, 0x00, 0x00, 0x00, 0x40]);
                const tagPayload = Buffer.alloc(64, 0x00);
                const footer = Buffer.alloc(10, 0x00);
                return Buffer.concat([id3Header, tagPayload, footer, makeValidMpegFrame()]);
            }
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        const sKey = Keys.bandKey('dark pop', 'en');
        const rainKey = Keys.themeKey('rain');
        const mp3Path = path.join(libDir, `${sKey}_${rainKey}_00001.mp3`);
        const txtPath = path.join(libDir, `${sKey}_${rainKey}_00001.txt`);
        await new Promise((r) => setTimeout(r, 5));
        const mp3Exists = await fs.access(mp3Path).then(() => true, () => false);
        const txtExists = await fs.access(txtPath).then(() => true, () => false);
        t.true(mp3Exists);
        t.true(txtExists);
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3Tag(mp3Data);
        mp3Tag.read({ id3v1: false, id3v2: true });
        t.is(mp3Tag.tags.title, 'T');
        t.is(mp3Tag.tags.artist, 'B');
        const v2 = mp3Tag.tags.v2;
        const uslt = v2.USLT;
        t.true(Array.isArray(uslt));
        t.true(0 < uslt.length);
        t.is(uslt[0].text, '[verse]\nla');
        const comm = v2.COMM;
        t.true(Array.isArray(comm) && 0 < comm.length);
        t.regex(comm[0].text, /^seed: \d+$/);
        const tagLen = Mp3.audioDataOffset(mp3Data);
        t.true(0 < tagLen);
        const remainder = mp3Data.subarray(tagLen);
        t.false(0x49 === remainder[0] && 0x44 === remainder[1] && 0x33 === remainder[2]);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator applies per-theme audioDuration and forwards seed and quality', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-dur-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'B', comment: '' }];
        cfg.themes = [{ band: sk, prompt: 'rain', enabled: true, audioDuration: 90 }];
        cfg.generation.lookahead = 1;
        cfg.generation.quality = 3;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            bandName: async () => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: undefined === theme ? undefined : '[verse]\nla'
            })
        };
        let captured;
        const fakeAudio = {
            generate: async (req) => {
                captured = { audioDuration: req.audioDuration, seed: req.seed, quality: req.quality };
                return makeValidMpegFrame();
            }
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async () => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        t.truthy(captured);
        t.is(captured?.audioDuration, 90);
        t.is(captured?.quality, 3);
        t.true(Number.isInteger(captured?.seed ?? -1) && (captured?.seed ?? -1) >= 0);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator calls bandName exactly once across two generations', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-band-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configPath = path.join(tempDir, 'config.json');
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true },
            { band: sk, prompt: '', enabled: true }
        ];
        cfg.generation.lookahead = 2;
        await fs.writeFile(configPath, JSON.stringify(cfg));
        const configStore = new ConfigStore(configPath);
        await configStore.load();
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        let bandNameCalls = 0;
        const fakeLlm = {
            bandName: async (_p, _l) => { bandNameCalls++; return 'B'; },
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: undefined === theme ? undefined : '[verse]\nla'
            })
        };
        const fakeAudio = {
            generate: async () => makeValidMpegFrame()
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 2;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        t.is(bandNameCalls, 1);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator with empty theme sends undefined lyrics and creates no txt', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-inst-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: '', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        let capturedLyrics = 'UNSET';
        let capturedDuration = 'UNSET';
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, _theme) => ({
                title: 'T',
                lyrics: undefined
            })
        };
        const fakeAudio = {
            generate: async (req) => {
                capturedLyrics = req.lyrics;
                capturedDuration = req.audioDuration;
                return makeValidMpegFrame();
            }
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        t.is(capturedLyrics, undefined);
        t.not(capturedDuration, null);
        t.not(capturedDuration, undefined);
        const sKey = Keys.bandKey('dark pop', 'en');
        const mp3Path = path.join(libDir, `${sKey}_instrumental_00001.mp3`);
        const txtPath = path.join(libDir, `${sKey}_instrumental_00001.txt`);
        await new Promise((r) => setTimeout(r, 5));
        const mp3Exists = await fs.access(mp3Path).then(() => true, () => false);
        const txtExists = await fs.access(txtPath).then(() => true, () => false);
        t.true(mp3Exists);
        t.false(txtExists);
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3Tag(mp3Data);
        mp3Tag.read({ id3v1: false, id3v2: true });
        const v2 = mp3Tag.tags.v2;
        t.true(undefined === v2.USLT || 0 === v2.USLT.length);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator with lyric theme sends configured audioDuration', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-dur-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'love', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        cfg.generation.audioDuration = 123;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        let capturedLyrics = 'UNSET';
        let capturedDuration = 'UNSET';
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, _theme) => ({
                title: 'T',
                lyrics: 'la la la'
            })
        };
        const fakeAudio = {
            generate: async (req) => {
                capturedLyrics = req.lyrics;
                capturedDuration = req.audioDuration;
                return makeValidMpegFrame();
            }
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        t.is(capturedLyrics, 'la la la');
        t.is(capturedDuration, 123);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator picks first enabled slot in round-robin order', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-slot-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        const rainKey = Keys.themeKey('rain');
        const loveKey = Keys.themeKey('love');
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true },
            { band: sk, prompt: 'love', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: undefined === theme ? undefined : '[verse]\nla'
            })
        };
        const fakeAudio = {
            generate: async () => makeValidMpegFrame()
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        const sKey = Keys.bandKey('dark pop', 'en');
        const rainPath = path.join(libDir, `${sKey}_${rainKey}_00001.mp3`);
        const lovePath = path.join(libDir, `${sKey}_${loveKey}_00001.mp3`);
        const rainExists = await fs.access(rainPath).then(() => true, () => false);
        const loveExists = await fs.access(lovePath).then(() => true, () => false);
        t.true(rainExists);
        t.false(loveExists);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator fills the lookahead buffer in round-robin playback order', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-order-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: 'B', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'a', enabled: true },
            { band: sk, prompt: 'b', enabled: true },
            { band: sk, prompt: 'c', enabled: true }
        ];
        cfg.generation.lookahead = 3;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const songThemes = [];
        const fakeLlm = {
            bandName: async () => 'B',
            song: async (_p, _l, theme) => {
                songThemes.push(theme);
                return { title: 'T', lyrics: '[verse]\nla' };
            }
        };
        const fakeAudio = {
            generate: async () => makeValidMpegFrame()
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 3;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async () => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        t.deepEqual(songThemes, ['a', 'b', 'c']);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator survives when audio backend does not return MP3 and sets generating false', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-ogg-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: undefined === theme ? undefined : '[verse]\nla'
            })
        };
        const fakeAudio = {
            generate: async () => Buffer.from('OggSdummycontent')
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return 1 === hasListenersCallCount;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        t.is(generator.generating, false);
        const files = await fs.readdir(libDir);
        const mp3Files = files.filter((f) => f.endsWith('.mp3'));
        t.is(mp3Files.length, 0);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator does not touch playback state (provider owns lastPlayedIndex and cursor)', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-noplay-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const rainKey = Keys.themeKey('rain');
        const playsBefore = stateStore.slotPlays(sk, rainKey);
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: undefined === theme ? undefined : '[verse]\nla'
            })
        };
        const fakeAudio = {
            generate: async () => makeValidMpegFrame()
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        t.is(stateStore.slotPlays(sk, rainKey), playsBefore);
        t.is(stateStore.getCursor(), undefined);
        t.is(await library.nextReady(sk, rainKey, playsBefore), 1);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator normalizes CRLF and trims title/lyrics on txt write', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-norm-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = Keys.bandKey('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ prompt: 'dark pop', language: 'en', bandName: '', comment: '' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: ' T\r\n ',
                lyrics: undefined === theme ? undefined : ' [verse]\r\nla\r '
            })
        };
        const fakeAudio = {
            generate: async () => makeValidMpegFrame()
        };
        let hasListenersCallCount = 0;
        const hasListeners = () => {
            hasListenersCallCount++;
            return hasListenersCallCount <= 1;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llmFactory: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        const sKey = Keys.bandKey('dark pop', 'en');
        const rainKey = Keys.themeKey('rain');
        const txtPath = path.join(libDir, `${sKey}_${rainKey}_00001.txt`);
        const mp3Path = path.join(libDir, `${sKey}_${rainKey}_00001.mp3`);
        await new Promise((r) => setTimeout(r, 5));
        const txtContent = await fs.readFile(txtPath, 'utf8');
        t.is(txtContent, 'T\n\n[verse]\nla');
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3Tag(mp3Data);
        mp3Tag.read({ id3v1: false, id3v2: true });
        t.is(mp3Tag.tags.title, 'T');
        const v2 = mp3Tag.tags.v2;
        const uslt = v2.USLT;
        t.true(Array.isArray(uslt));
        t.true(0 < uslt.length);
        t.is(uslt[0].text, '[verse]\nla');
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
//# sourceMappingURL=generator.test.js.map