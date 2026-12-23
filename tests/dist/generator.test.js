import test from 'ava';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { Generator } from '#backend/generator.js';
import { ConfigStore } from '#backend/config.js';
import { StateStore } from '#backend/state.js';
import { Library } from '#backend/library.js';
import MP3Tag from 'mp3tag.js';
import { Keys } from '#backend/keys.js';
import { Failure, Rejection } from '#backend/failure.js';
import { AceStepClient } from '#backend/acestep.js';
import { testBandId } from './fixtures.js';
const MP3TagCtor = MP3Tag;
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
            onSongReady: () => { },
            llm: () => undefined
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
            onSongReady: () => { },
            llm: () => undefined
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [{ band: sk, prompt: 'rain', enabled: true }];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        let listenersActive = true;
        let audioCalls = 0;
        const fakeLlm = {
            style: async (_d, _l) => 'Fake Style',
            bandName: async () => 'Fake Band',
            song: async () => ({ title: 'Fake Song', lyrics: '[verse]\nfake rain lyrics' })
        };
        let resolveAudioStarted = () => { };
        const audioStarted = new Promise((resolve) => { resolveAudioStarted = resolve; });
        let resolveReleaseAudio = () => { };
        const releaseAudio = new Promise((resolve) => { resolveReleaseAudio = resolve; });
        const fakeAudioClient = {
            generate: async () => {
                audioCalls = audioCalls + 1;
                resolveAudioStarted();
                await releaseAudio;
                return makeValidMpegFrame();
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudioClient
        };
        const generator = new Generator(deps);
        generator.kick();
        await audioStarted;
        t.is(generator.generating, true);
        t.is(audioCalls, 1);
        generator.kick();
        t.is(audioCalls, 1);
        listenersActive = false;
        resolveReleaseAudio();
        await waitForIdle(generator);
        t.is(generator.generating, false);
        t.is(audioCalls, 1);
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
function makeValidMpegFrame() {
    const byte2 = (10 << 4) | (0 << 2) | (0 << 1);
    const header = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 160 * 1000) / 44100);
    return Buffer.concat([header, Buffer.alloc(frameLen - 4)]);
}
function waitForIdle(generator) {
    return new Promise((resolve, reject) => {
        const deadline = Date.now() + 9000;
        const tick = () => {
            if (!generator.generating && !generator.audioQueue.running) {
                resolve();
            }
            else if (Date.now() > deadline) {
                reject(new Error('Generator did not become idle within 9 s'));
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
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
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        const sKey = testBandId('dark pop', 'en');
        const rainKey = Keys.themeKey('rain');
        const mp3Path = path.join(libDir, `${sKey}_${rainKey}_00001.mp3`);
        const txtPath = path.join(libDir, `${sKey}_${rainKey}_00001.txt`);
        await new Promise((r) => setTimeout(r, 5));
        const mp3Exists = await fs.access(mp3Path).then(() => true, () => false);
        const txtExists = await fs.access(txtPath).then(() => true, () => false);
        t.true(mp3Exists);
        t.true(txtExists);
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3TagCtor(mp3Data);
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
        t.true(0x49 === mp3Data[0] && 0x44 === mp3Data[1] && 0x33 === mp3Data[2], 'the saved file must begin with an ID3v2 tag');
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: 'B', description: '', language: 'en' }];
        cfg.themes = [{ band: sk, prompt: 'rain', enabled: true, audioDuration: 90 }];
        cfg.generation.lookahead = 1;
        cfg.generation.quality = 3;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async () => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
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
            return hasListenersCallCount <= 2;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async () => { },
            llm: () => fakeLlm,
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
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
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => { bandNameCalls++; return 'B'; },
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
            })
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
            sleep: async (_ms) => { },
            llm: () => fakeLlm,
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
test('Generator with empty theme sends [Instrumental] lyrics and saves the title as its txt', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-inst-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [
            { band: sk, prompt: '', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        let capturedLyrics;
        let capturedDuration = 'UNSET';
        const fakeLlm = {
            style: async (_d, _l) => 'B',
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        t.is(capturedLyrics, '[Instrumental]');
        t.not(capturedDuration, null);
        t.not(capturedDuration, undefined);
        const sKey = testBandId('dark pop', 'en');
        const mp3Path = path.join(libDir, `${sKey}_instrumental_00001.mp3`);
        const txtPath = path.join(libDir, `${sKey}_instrumental_00001.txt`);
        await new Promise((r) => setTimeout(r, 5));
        const mp3Exists = await fs.access(mp3Path).then(() => true, () => false);
        t.true(mp3Exists);
        t.is(await fs.readFile(txtPath, 'utf8'), 'T');
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3TagCtor(mp3Data);
        mp3Tag.read({ id3v1: false, id3v2: true });
        const v2 = mp3Tag.tags.v2;
        t.falsy(v2.USLT?.length);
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [
            { band: sk, prompt: 'love', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        cfg.generation.audioDuration = 123;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        let capturedLyrics;
        let capturedDuration = 'UNSET';
        const fakeLlm = {
            style: async (_d, _l) => 'B',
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
            llm: () => fakeLlm,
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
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
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        const sKey = testBandId('dark pop', 'en');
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: 'B', description: '', language: 'en' }];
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
            style: async (_d, _l) => 'B',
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
            return hasListenersCallCount <= 4;
        };
        const deps = {
            configStore,
            stateStore,
            library,
            fetchImpl: globalThis.fetch,
            hasListeners,
            onSongReady: () => { },
            sleep: async () => { },
            llm: () => fakeLlm,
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
            })
        };
        const fakeAudio = {
            generate: async () => Buffer.from('OggSdummycontent')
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
            llm: () => fakeLlm,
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
test('Generator rejects ID3-prefixed audio with no complete MPEG frame and writes nothing', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-id3garbage-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
            })
        };
        const fakeAudio = {
            generate: async () => {
                const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40]);
                const tagPayload = Buffer.alloc(64, 0x00);
                const garbage = Buffer.concat([Buffer.from('TAG'), Buffer.alloc(125)]);
                return Buffer.concat([id3Header, tagPayload, garbage]);
            }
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
            llm: () => fakeLlm,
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
test('Generator rejects raw sync audio with no complete MPEG frame and writes nothing', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-rawsync-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
            })
        };
        const fakeAudio = {
            generate: async () => Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(500, 1)])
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
            llm: () => fakeLlm,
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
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
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        t.is(stateStore.slotPlays(sk, rainKey), playsBefore);
        t.is(stateStore.getCursor(), undefined);
        t.true(await library.has(sk, rainKey, playsBefore + 1, 'mp3'));
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
test('Generator never overwrites a manual band name saved while the LLM name promise is deferred', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-race-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configPath = path.join(tempDir, 'config.json');
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: 'original desc', language: 'en' }];
        cfg.themes = [{ band: sk, prompt: 'rain', enabled: true }];
        cfg.generation.lookahead = 1;
        await fs.writeFile(configPath, JSON.stringify(cfg));
        const configStore = new ConfigStore(configPath);
        await configStore.load();
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        let releaseName = () => { };
        const nameDeferred = new Promise((resolve) => { releaseName = resolve; });
        let bandNameCalls = 0;
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => {
                bandNameCalls++;
                return nameDeferred;
            },
            song: async (_p, _l, theme) => ({
                title: 'T',
                lyrics: theme ? '[verse]\nla' : undefined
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        const deadline = Date.now() + 9000;
        while (0 === bandNameCalls && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 2));
        }
        t.is(bandNameCalls, 1);
        const manual = structuredClone(configStore.config);
        manual.bands[0].name = 'Manual Name';
        await configStore.save(manual);
        releaseName('LLM Name');
        await waitForIdle(generator);
        await new Promise((r) => setTimeout(r, 5));
        t.is(bandNameCalls, 1);
        t.is(configStore.nameOf(sk), 'Manual Name');
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDisk.bands[0].name, 'Manual Name');
        t.is(onDisk.bands[0].style, 'dark pop');
        t.is(onDisk.bands[0].description, 'original desc');
        t.is(onDisk.bands[0].id, sk);
        const rainKey = Keys.themeKey('rain');
        const mp3Path = path.join(libDir, `${sk}_${rainKey}_00001.mp3`);
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3TagCtor(mp3Data);
        mp3Tag.read({ id3v1: false, id3v2: true });
        t.is(mp3Tag.tags.artist, 'Manual Name');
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
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [
            { band: sk, prompt: 'rain', enabled: true }
        ];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => 'B',
            song: async (_p, _l, theme) => ({
                title: ' T\r\n ',
                lyrics: theme ? ' [verse]\r\nla\r ' : undefined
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
            llm: () => fakeLlm,
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        const sKey = testBandId('dark pop', 'en');
        const rainKey = Keys.themeKey('rain');
        const txtPath = path.join(libDir, `${sKey}_${rainKey}_00001.txt`);
        const mp3Path = path.join(libDir, `${sKey}_${rainKey}_00001.mp3`);
        await new Promise((r) => setTimeout(r, 5));
        const txtContent = await fs.readFile(txtPath, 'utf8');
        t.is(txtContent, 'T\n\n[verse]\nla');
        const mp3Data = await fs.readFile(mp3Path);
        const mp3Tag = new MP3TagCtor(mp3Data);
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
test.serial('Generator logs no style, prompt, generated name, or error values and never console.errors the error', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-leak-'));
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const secretStyle = 'distinct-style-secret';
        const secretPrompt = 'distinct-prompt-secret';
        const secretName = 'distinct-name-secret';
        const secretError = 'distinct-error-secret';
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = testBandId(secretStyle, 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: secretStyle, name: '', description: '', language: 'en' }];
        cfg.themes = [{ band: sk, prompt: secretPrompt, enabled: true }];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(libDir);
        const fakeLlm = {
            style: async (_d, _l) => 'B',
            bandName: async (_p, _l) => {
                throw new Error(secretError);
            },
            song: async (_p, _l, _theme) => ({
                title: 'T',
                lyrics: undefined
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
        const capturedLogs = [];
        const capturedErrors = [];
        const originalLog = console.log;
        const originalError = console.error;
        console.log = (...args) => {
            capturedLogs.push(args.map((a) => String(a)).join(' '));
        };
        console.error = (...args) => {
            capturedErrors.push(args.map((a) => String(a)).join(' '));
        };
        try {
            const deps = {
                configStore,
                stateStore,
                library,
                fetchImpl: globalThis.fetch,
                hasListeners,
                onSongReady: () => { },
                sleep: async (_ms) => { },
                llm: () => fakeLlm,
                audioFactory: () => fakeAudio
            };
            const generator = new Generator(deps);
            generator.kick();
            await waitForIdle(generator);
            t.is(capturedErrors.length, 0, `console.error was called: ${capturedErrors.join(' | ')}`);
            for (const line of capturedLogs) {
                t.false(line.includes(secretStyle), `log line must not contain the style: ${line}`);
                t.false(line.includes(secretPrompt), `log line must not contain the prompt: ${line}`);
                t.false(line.includes(secretName), `log line must not contain the generated name: ${line}`);
                t.false(line.includes(secretError), `log line must not contain the error: ${line}`);
            }
            t.true(capturedLogs.some((line) => line.includes('generation cycle failed')), `expected the safe category log, got: ${capturedLogs.join(' | ')}`);
        }
        finally {
            console.log = originalLog;
            console.error = originalError;
        }
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
async function captureCycleLogs(audio, prompt, llm) {
    const returnValue = [];
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-failure-'));
    const originalLog = console.log;
    try {
        const libDir = path.join(tempDir, 'library');
        await fs.mkdir(libDir);
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const bandId = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: bandId, style: 'dark pop', name: 'Band', description: '', language: 'en' }];
        cfg.themes = [{ band: bandId, prompt, enabled: true }];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        let hasListenersCallCount = 0;
        console.log = (...args) => {
            returnValue.push(args.map((a) => String(a)).join(' '));
        };
        const generator = new Generator({
            configStore,
            stateStore,
            library: new Library(libDir),
            fetchImpl: globalThis.fetch,
            hasListeners: () => {
                hasListenersCallCount++;
                return hasListenersCallCount <= 2;
            },
            onSongReady: () => { },
            sleep: async (_ms) => { },
            llm: () => llm,
            audioFactory: () => audio
        });
        generator.kick();
        await waitForIdle(generator);
        await generator.audioQueue.run('drain', async () => { });
    }
    finally {
        console.log = originalLog;
        await fs.rm(tempDir, { recursive: true });
    }
    return returnValue;
}
const failureLlm = {
    style: async (_d, _l) => 'B',
    bandName: async (_p, _l) => 'Band',
    song: async (_p, _l, theme) => ({
        title: 'T',
        lyrics: theme ? '[Verse]\nline' : undefined
    })
};
for (const prompt of ['rain', '']) {
    const kind = '' === prompt ? 'instrumental' : 'lyrical';
    test.serial(`Generator logs why a ${kind} audio job failed when the backend returns no MP3`, async (t) => {
        const logs = await captureCycleLogs({ generate: async () => Buffer.from('not audio at all') }, prompt, failureLlm);
        t.true(logs.some((line) => line.includes('audio generation failed: Backend did not return MP3')), logs.join(' | '));
    });
}
test.serial('Generator logs the network error code of a failed audio job and keeps the raw message out', async (t) => {
    const cause = Object.assign(new Error('connect ECONNREFUSED secret-host:8001'), { code: 'ECONNREFUSED' });
    const logs = await captureCycleLogs({
        generate: async () => {
            throw new TypeError('fetch failed for secret-host', { cause });
        }
    }, 'rain', failureLlm);
    t.true(logs.some((line) => line.includes('audio generation failed: TypeError (ECONNREFUSED)')), logs.join(' | '));
    t.false(logs.join('\n').includes('secret-host'));
});
test.serial('Generator logs why a generation cycle failed', async (t) => {
    const logs = await captureCycleLogs({ generate: async () => makeValidMpegFrame() }, 'rain', undefined);
    t.true(logs.some((line) => line.includes('generation cycle failed: no enabled text service with a model')), logs.join(' | '));
});
async function whileGenerating(options, check) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-reuse-'));
    let listening = true;
    let generator;
    try {
        const bandId = testBandId('dark pop', 'en');
        const run = { libDir: path.join(tempDir, 'library'), stem: `${bandId}_${Keys.themeKey(options.prompt)}_`, songCalls: 0, prompts: [], pauses: 0 };
        await fs.mkdir(run.libDir);
        if (options.saved) {
            await fs.writeFile(path.join(run.libDir, `${run.stem}00001.txt`), options.saved);
        }
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: bandId, style: 'dark pop', name: 'Band', description: '', language: 'en' }];
        cfg.themes = [{ band: bandId, prompt: options.prompt, enabled: true }];
        cfg.generation.lookahead = options.lookahead;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const llm = {
            ...failureLlm,
            song: async (_p, _l, theme) => {
                run.songCalls++;
                return { title: `Title ${run.songCalls}`, lyrics: theme ? '[Verse]\nline' : undefined };
            }
        };
        generator = new Generator({
            configStore,
            stateStore,
            library: new Library(run.libDir),
            fetchImpl: globalThis.fetch,
            hasListeners: () => listening,
            onSongReady: () => { },
            sleep: async (ms) => {
                if (30000 === ms) {
                    run.pauses++;
                    await options.pause?.();
                }
                await new Promise((resolve) => setTimeout(resolve, 1));
            },
            llm: () => llm,
            audioFactory: () => ({
                generate: async (request) => {
                    run.prompts.push(request.prompt);
                    return options.generate(run.prompts.length);
                }
            })
        });
        generator.kick();
        await check(run);
    }
    finally {
        listening = false;
        if (generator) {
            generator.kick();
            await waitForIdle(generator);
        }
        await fs.rm(tempDir, { recursive: true });
    }
}
async function until(condition) {
    const deadline = Date.now() + 9000;
    while (!await condition() && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2));
    }
}
async function fileExists(file) {
    return fs.access(file).then(() => true, () => false);
}
for (const prompt of ['rain', '']) {
    const kind = '' === prompt ? 'instrumental' : 'lyrical';
    test(`Generator asks the LLM once for a ${kind} song and pauses after each failed audio attempt`, async (t) => {
        await whileGenerating({
            prompt,
            lookahead: 1,
            generate: async (attempt) => {
                if (attempt < 4) {
                    throw new TypeError('fetch failed');
                }
                return makeValidMpegFrame();
            }
        }, async (run) => {
            await until(async () => fileExists(path.join(run.libDir, `${run.stem}00001.mp3`)));
            t.true(await fileExists(path.join(run.libDir, `${run.stem}00001.mp3`)));
            t.is(run.songCalls, 1);
            t.deepEqual(run.prompts, Array(4).fill('dark pop. Title: "Title 1"'));
            t.is(run.pauses, 3);
        });
    });
}
test('Generator reuses an instrumental title saved by an earlier run', async (t) => {
    await whileGenerating({ prompt: '', lookahead: 1, saved: 'Saved title', generate: async () => makeValidMpegFrame() }, async (run) => {
        await until(async () => fileExists(path.join(run.libDir, `${run.stem}00001.mp3`)));
        t.deepEqual(run.prompts, ['dark pop. Title: "Saved title"']);
        t.is(run.songCalls, 0);
    });
});
for (const prompt of ['rain', '']) {
    const kind = '' === prompt ? 'instrumental' : 'lyrical';
    test(`Generator prepares the next ${kind} song while the audio queue pauses`, async (t) => {
        let resume = () => { };
        const held = new Promise((resolve) => {
            resume = resolve;
        });
        await whileGenerating({
            prompt,
            lookahead: 2,
            generate: async (attempt) => {
                if (1 === attempt) {
                    throw new TypeError('fetch failed');
                }
                return makeValidMpegFrame();
            },
            pause: () => held
        }, async (run) => {
            await until(async () => fileExists(path.join(run.libDir, `${run.stem}00002.txt`)));
            await new Promise((resolve) => setTimeout(resolve, 50));
            const attempts = run.prompts.length;
            const songCalls = run.songCalls;
            resume();
            t.is(attempts, 1);
            t.is(songCalls, 2);
            await until(async () => fileExists(path.join(run.libDir, `${run.stem}00001.mp3`)));
            t.true(await fileExists(path.join(run.libDir, `${run.stem}00001.mp3`)));
            t.true(await fileExists(path.join(run.libDir, `${run.stem}00002.mp3`)));
            t.is(run.songCalls, 2);
        });
    });
}
test('Generator asks for one title per instrumental song while the audio is being generated', async (t) => {
    let release = () => { };
    const held = new Promise((resolve) => {
        release = resolve;
    });
    await whileGenerating({
        prompt: '',
        lookahead: 2,
        generate: async () => {
            await held;
            return makeValidMpegFrame();
        }
    }, async (run) => {
        await until(() => 1 <= run.prompts.length && 2 <= run.songCalls);
        await new Promise((resolve) => setTimeout(resolve, 50));
        const songCalls = run.songCalls;
        release();
        t.is(songCalls, 2);
    });
});
test('Generator obtains the LLM client via the deps llm accessor during generation', async (t) => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-llm-accessor-'));
    try {
        const configStore = new ConfigStore(path.join(tempDir, 'config.json'));
        await configStore.load();
        const sk = testBandId('dark pop', 'en');
        const cfg = ConfigStore.defaultConfig();
        cfg.bands = [{ id: sk, style: 'dark pop', name: '', description: '', language: 'en' }];
        cfg.themes = [{ band: sk, prompt: 'rain', enabled: true }];
        cfg.generation.lookahead = 1;
        await configStore.save(cfg);
        const stateStore = new StateStore(path.join(tempDir, 'state.json'));
        await stateStore.load();
        const library = new Library(path.join(tempDir, 'library'));
        await fs.mkdir(path.join(tempDir, 'library'), { recursive: true });
        let accessorCalls = 0;
        const fakeLlm = {
            style: async () => 'S',
            bandName: async () => 'B',
            song: async () => ({ title: 'T', lyrics: '[verse]\nla' })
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
            llm: () => {
                accessorCalls++;
                return fakeLlm;
            },
            audioFactory: () => fakeAudio
        };
        const generator = new Generator(deps);
        generator.kick();
        await waitForIdle(generator);
        t.true(1 <= accessorCalls, 'the accessor must be used to obtain the LLM client');
    }
    finally {
        await fs.rm(tempDir, { recursive: true });
    }
});
async function radio(audio, options = {}) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-gen-reject-'));
    const libDir = path.join(tempDir, 'library');
    await fs.mkdir(libDir);
    const configPath = path.join(tempDir, 'config.json');
    const configStore = new ConfigStore(configPath);
    await configStore.load();
    const sk = testBandId('dark pop', 'en');
    const cfg = ConfigStore.defaultConfig();
    cfg.bands = [{ id: sk, style: 'dark pop', name: 'B', description: '', language: 'en' }];
    cfg.themes = (options.prompts ?? ['rain', 'sun']).map((prompt) => ({ band: sk, prompt, enabled: true }));
    cfg.generation.lookahead = options.lookahead ?? 1;
    cfg.generation.disableRejectedThemes = options.disable ?? false;
    await configStore.save(cfg);
    const stateStore = new StateStore(path.join(tempDir, 'state.json'));
    await stateStore.load();
    const library = new Library(libDir);
    let titles = 0;
    let listening = true;
    let checks = 0;
    let ready = 0;
    const themes = [];
    const sleeps = [];
    const fakeLlm = {
        style: async () => 'B',
        bandName: async () => 'B',
        song: async (_style, _language, theme) => {
            themes.push(theme);
            return { title: `Song${++titles}`, lyrics: '[verse]\nla' };
        }
    };
    const generator = new Generator({
        configStore,
        stateStore,
        library,
        fetchImpl: globalThis.fetch,
        hasListeners: () => {
            checks++;
            return listening;
        },
        onSongReady: () => { ready++; },
        sleep: async (ms) => {
            sleeps.push(ms);
            await (30000 === ms && options.pause ? options.pause : new Promise((resolve) => { setImmediate(resolve); }));
        },
        llm: () => fakeLlm,
        audioFactory: () => ({ generate: async (request) => audio(/Title: "(.*)"/.exec(request.prompt)[1], generator, request) })
    });
    return {
        generator,
        stateStore,
        library,
        libDir,
        configStore,
        configPath,
        saved: async () => JSON.parse(await fs.readFile(configPath, 'utf8')).themes.map((theme) => [theme.prompt ?? '', theme.enabled]),
        titles: () => titles,
        themes,
        sleeps,
        checks: () => checks,
        ready: () => ready,
        leave: () => {
            listening = false;
            generator.kick();
        },
        stop: async () => {
            listening = false;
            generator.kick();
            await waitForIdle(generator);
            await fs.rm(tempDir, { recursive: true });
        }
    };
}
async function texts(libDir) {
    const files = await fs.readdir(libDir);
    return Promise.all(files.filter((file) => file.endsWith('.txt')).sort().map((file) => fs.readFile(path.join(libDir, file), 'utf8')));
}
const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function quiet(station) {
    let seen = -1;
    for (let still = 0; still < 10; still++) {
        await delay(5);
        if (seen !== station.checks() || process.getActiveResourcesInfo().includes('FSReqPromise')) {
            seen = station.checks();
            still = 0;
        }
    }
}
async function cycles(station) {
    for (let iL1 = 0; iL1 < 5; iL1++) {
        station.generator.kick();
        await quiet(station);
    }
}
const sun = Keys.themeKey('sun');
const rain = Keys.themeKey('rain');
async function play(station, themeKey) {
    const band = testBandId('dark pop', 'en');
    await Promise.all([station.stateStore.setLastPlayedIndex(band, themeKey, 1), station.stateStore.setCursor(band, themeKey, 1)]);
    station.generator.kick();
}
test.serial('Generator passes over a rejected theme until the next song starts', async (t) => {
    const logs = [];
    const original = console.log;
    const errors = [];
    const station = await radio((title, generator) => {
        errors.push(generator.audioError);
        if ('Song1' === title) {
            throw new Rejection('refused');
        }
        return makeValidMpegFrame();
    });
    console.log = (line) => { logs.push(line); };
    try {
        station.generator.kick();
        await until(() => 2 === errors.length && !station.generator.audioError);
        await cycles(station);
        t.deepEqual(errors, [undefined, 'refused']);
        t.deepEqual(station.themes, ['rain', 'sun']);
        t.deepEqual(await station.saved(), [['rain', true], ['sun', true]]);
        t.deepEqual(station.generator.themeErrors, []);
        t.deepEqual(await texts(station.libDir), ['Song2\n\n[verse]\nla']);
        t.false(station.sleeps.includes(30000));
        t.true(logs.some((line) => line.endsWith('[generator] song "Song1" rejected, on to the next theme: refused')), logs.join(' | '));
        await play(station, sun);
        await until(() => 3 === station.themes.length && !station.generator.audioQueue.running);
        t.deepEqual(station.themes, ['rain', 'sun', 'rain']);
    }
    finally {
        console.log = original;
        await station.stop();
    }
});
for (const [name, prompts, themes, pauses] of [
    ['two themes', ['rain', 'sun'], ['rain', 'sun', 'rain', 'sun', 'rain'], [0, 0, 1, 1, 2]],
    ['one theme', ['rain'], ['rain', 'rain', 'rain'], [0, 1, 2]]
]) {
    test(`Generator pauses once per round of rejections with ${name}`, async (t) => {
        const seen = [];
        const station = await radio((title) => {
            seen.push(station.sleeps.filter((ms) => 30000 === ms).length);
            if (`Song${themes.length}` !== title) {
                throw new Rejection('refused');
            }
            return makeValidMpegFrame();
        }, { prompts });
        try {
            station.generator.kick();
            await until(() => themes.length === seen.length && !station.generator.audioError);
            t.deepEqual(seen, pauses);
            t.deepEqual(station.themes.slice(0, themes.length), themes);
        }
        finally {
            await station.stop();
        }
    });
}
test('Generator takes every theme back when the ones left are all passed over', async (t) => {
    const station = await radio(async (title) => {
        if ('Song1' === title) {
            throw new Rejection('refused');
        }
        if ('Song2' === title) {
            await station.configStore.transact((current) => ({ config: { ...current, themes: [current.themes[0], { ...current.themes[1], enabled: false }] } }));
        }
        return makeValidMpegFrame();
    });
    try {
        station.generator.kick();
        await until(() => 3 === station.themes.length && !station.generator.audioQueue.running);
        t.deepEqual(station.themes, ['rain', 'sun', 'rain']);
    }
    finally {
        await station.stop();
    }
});
test.serial('Generator turns off the theme of a refused song and goes on with the next one', async (t) => {
    const logs = [];
    const original = console.log;
    let submitted = 0;
    const fakeFetch = async () => 1 === ++submitted
        ? Response.json({ detail: 'no such\nvoice' }, { status: 400 })
        : Response.json({ data: { task_id: 'a' } });
    const client = new AceStepClient({ url: 'http://ace', apiKey: '', api: 'acestep', model: '' }, fakeFetch, async () => { });
    const station = await radio(async (title, _generator, request) => 'Song1' === title ? client.generate(request) : makeValidMpegFrame(), { disable: true });
    console.log = (line) => { logs.push(line); };
    try {
        station.generator.kick();
        await until(async () => (await fs.readdir(station.libDir)).some((file) => file.endsWith('.mp3')));
        t.deepEqual(station.themes, ['rain', 'sun']);
        t.deepEqual(await station.saved(), [['rain', false], ['sun', true]]);
        t.deepEqual(await texts(station.libDir), ['Song2\n\n[verse]\nla']);
        t.false(station.sleeps.includes(30000));
        t.is(station.generator.audioError, undefined);
        t.deepEqual(station.generator.themeErrors, [{ band: testBandId('dark pop', 'en'), themeKey: rain, reason: 'acestep answered 400: no such voice' }]);
        t.true(logs.some((line) => line.endsWith('[generator] theme off after "Song1": acestep answered 400: no such voice')), logs.join(' | '));
    }
    finally {
        console.log = original;
        await station.stop();
    }
});
test('Generator asks for nothing once every theme is refused, until one is turned on again', async (t) => {
    const calls = [];
    const station = await radio((title) => {
        calls.push(title);
        if ('Song3' !== title) {
            throw new Rejection('refused');
        }
        return makeValidMpegFrame();
    }, { disable: true });
    try {
        station.generator.kick();
        await until(() => 2 === station.generator.themeErrors.length);
        await cycles(station);
        t.deepEqual(calls, ['Song1', 'Song2']);
        t.is(station.titles(), 2);
        t.deepEqual(await station.saved(), [['rain', false], ['sun', false]]);
        t.deepEqual(await texts(station.libDir), []);
        await station.configStore.transact((current) => ({ config: { ...current, themes: [current.themes[0], { ...current.themes[1], enabled: true }] } }));
        station.generator.clearThemeErrors();
        station.generator.kick();
        await until(() => 3 === calls.length && !station.generator.audioError);
        t.deepEqual(station.themes, ['rain', 'sun', 'sun']);
        t.deepEqual(station.generator.themeErrors, []);
    }
    finally {
        await station.stop();
    }
});
test('Generator forgets the error of a theme that is gone', async (t) => {
    const station = await radio(() => { throw new Rejection('refused'); }, { disable: true });
    try {
        station.generator.kick();
        await until(() => 2 === station.generator.themeErrors.length);
        await station.configStore.transact((current) => ({ config: { ...current, themes: [current.themes[1]] } }));
        t.deepEqual(station.generator.themeErrors.map((error) => error.themeKey), [sun]);
    }
    finally {
        await station.stop();
    }
});
for (const [name, prompts] of [['edited', ['snow', 'sun']], ['removed', ['sun']]]) {
    test(`Generator turns nothing off when the refused theme is ${name} during the request`, async (t) => {
        const calls = [];
        const station = await radio(async (title) => {
            calls.push(title);
            if ('Song1' === title) {
                await station.configStore.transact((current) => ({ config: { ...current, themes: prompts.map((prompt) => ({ ...current.themes[0], prompt })) } }));
                throw new Rejection('refused');
            }
            return makeValidMpegFrame();
        }, { disable: true });
        try {
            station.generator.kick();
            await until(() => 2 === calls.length && !station.generator.audioError);
            t.deepEqual(await station.saved(), prompts.map((prompt) => [prompt, true]));
            t.deepEqual(station.generator.themeErrors, []);
            t.deepEqual(await texts(station.libDir), ['Song2\n\n[verse]\nla']);
            t.false(station.sleeps.includes(30000));
        }
        finally {
            await station.stop();
        }
    });
}
test.serial('Generator pauses when the theme turned off cannot be saved', async (t) => {
    const logs = [];
    const original = console.log;
    let release = () => { };
    const pause = new Promise((resolve) => { release = resolve; });
    const station = await radio(async (title) => {
        if ('Song1' === title) {
            await fs.rm(station.configPath);
            await fs.mkdir(station.configPath);
            throw new Rejection('refused');
        }
        return makeValidMpegFrame();
    }, { pause, disable: true });
    console.log = (line) => { logs.push(line); };
    try {
        station.generator.kick();
        await until(() => station.sleeps.includes(30000));
        await cycles(station);
        t.is(station.titles(), 1);
        t.is(station.generator.audioError, 'refused');
        t.deepEqual(station.generator.themeErrors, []);
        t.true(station.configStore.config.themes[0].enabled);
        t.true(logs.some((line) => line.includes('saving the theme turned off failed: ')), logs.join(' | '));
        release();
        await until(() => 2 === station.titles() && !station.generator.audioError);
    }
    finally {
        release();
        console.log = original;
        await station.stop();
    }
});
test('Generator leaves the queued songs of a theme that is off', async (t) => {
    const calls = [];
    let release = () => { };
    const hold = new Promise((resolve) => { release = resolve; });
    const station = await radio(async (title) => {
        calls.push(title);
        await hold;
        throw new Rejection('refused');
    }, { prompts: ['rain'], lookahead: 2, disable: true });
    try {
        station.generator.kick();
        await until(() => 2 === station.titles() && 1 === calls.length);
        await cycles(station);
        release();
        await until(() => 1 === station.generator.themeErrors.length && !station.generator.audioQueue.running);
        await cycles(station);
        t.deepEqual(calls, ['Song1']);
        t.is(station.titles(), 2);
    }
    finally {
        release();
        await station.stop();
    }
});
for (const [name, refusal] of [
    ['a failed task', [{ data: { task_id: 'a' } }, { data: [{ task_id: 'a', status: 2, result: '[{"error":"out of memory"}]' }] }]],
    ['a 503', [503]]
]) {
    test(`Generator sends the saved text again after ${name} of ACE-Step`, async (t) => {
        const replies = [...refusal, { data: { task_id: 'b' } }, { data: [{ task_id: 'b', status: 1, result: '[{"file":"/a.mp3"}]' }] }];
        const sent = [];
        const fakeFetch = async (input, init) => {
            if (String(input).endsWith('/release_task')) {
                const { prompt, lyrics } = JSON.parse(init.body);
                sent.push({ prompt, lyrics });
            }
            const reply = replies.shift();
            return !reply ? new Response(new Uint8Array(makeValidMpegFrame()))
                : 'number' === typeof reply ? new Response('', { status: reply }) : Response.json(reply);
        };
        const client = new AceStepClient({ url: 'http://ace', apiKey: '', api: 'acestep', model: '' }, fakeFetch, async () => { });
        const station = await radio((_title, _generator, request) => client.generate(request));
        try {
            station.generator.kick();
            await until(async () => (await fs.readdir(station.libDir)).some((file) => file.endsWith('.mp3')));
            t.is(sent.length, 2);
            t.deepEqual(sent[1], sent[0]);
            t.is(station.titles(), 1);
            t.deepEqual(await texts(station.libDir), ['Song1\n\n[verse]\nla']);
            t.deepEqual(await station.saved(), [['rain', true], ['sun', true]]);
            t.deepEqual(station.generator.themeErrors, []);
        }
        finally {
            await station.stop();
        }
    });
}
test('Generator keeps a song through other failures and reports the last one', async (t) => {
    const reported = [];
    let attempts = 0;
    const station = await radio((_title, generator) => {
        reported.push(generator.audioError);
        attempts++;
        if (6 > attempts) {
            throw new Failure(`busy ${attempts}`);
        }
        return makeValidMpegFrame();
    });
    try {
        station.generator.kick();
        await until(() => 6 === attempts && !station.generator.audioError);
        t.deepEqual(reported, [undefined, 'busy 1', 'busy 2', 'busy 3', 'busy 4', 'busy 5']);
        t.is(station.titles(), 1);
    }
    finally {
        await station.stop();
    }
});
test('Generator reports audio that is not MP3 until the audio error is cleared', async (t) => {
    const station = await radio(() => Buffer.from('OggSdummycontent'));
    try {
        station.generator.kick();
        await until(() => !!station.generator.audioError);
        t.is(station.generator.audioError, 'Backend did not return MP3');
    }
    finally {
        await station.stop();
    }
    station.generator.clearAudioError();
    t.is(station.generator.audioError, undefined);
});
function song(station, themeKey, index, extension) {
    return station.library.pathFor(testBandId('dark pop', 'en'), themeKey, index, extension);
}
test('Generator fills a gap with the next number to play', async (t) => {
    const station = await radio(() => makeValidMpegFrame(), { prompts: ['rain'] });
    try {
        await station.stateStore.setLastPlayedIndex(testBandId('dark pop', 'en'), rain, 1);
        await fs.writeFile(song(station, rain, 3, 'mp3'), 'data');
        station.generator.kick();
        await quiet(station);
        t.true(await fileExists(song(station, rain, 2, 'mp3')));
        t.false(await fileExists(song(station, rain, 4, 'mp3')));
        t.is(station.titles(), 1);
    }
    finally {
        await station.stop();
    }
});
test('Generator makes the audio of a saved text for its number', async (t) => {
    const sent = [];
    const station = await radio((title) => {
        sent.push(title);
        return makeValidMpegFrame();
    }, { prompts: ['rain'] });
    try {
        await fs.writeFile(song(station, rain, 1, 'txt'), 'Kept\n\n[verse]\nla');
        station.generator.kick();
        await quiet(station);
        t.deepEqual(sent, ['Kept']);
        t.is(station.titles(), 0);
        t.true(await fileExists(song(station, rain, 1, 'mp3')));
    }
    finally {
        await station.stop();
    }
});
test('Generator waits without checking while the songs ahead are ready', async (t) => {
    const station = await radio(() => makeValidMpegFrame(), { prompts: ['rain'] });
    try {
        await fs.writeFile(song(station, rain, 1, 'mp3'), 'data');
        station.generator.kick();
        await quiet(station);
        const seen = station.checks();
        await delay(300);
        t.is(station.checks(), seen);
        t.true(station.generator.generating);
        t.is(station.titles(), 0);
        t.is(await station.generator.readyCount(), 1);
    }
    finally {
        await station.stop();
    }
});
test('Generator wakes when a song starts', async (t) => {
    const station = await radio(() => makeValidMpegFrame(), { prompts: ['rain'] });
    try {
        station.generator.kick();
        await quiet(station);
        t.is(station.titles(), 1);
        await play(station, rain);
        await quiet(station);
        t.is(station.titles(), 2);
        t.true(await fileExists(song(station, rain, 2, 'mp3')));
    }
    finally {
        await station.stop();
    }
});
test('Generator wakes when a theme is turned on', async (t) => {
    const station = await radio(() => makeValidMpegFrame(), { prompts: ['rain'] });
    const turn = (enabled) => station.configStore.transact((current) => ({ config: { ...current, themes: [{ ...current.themes[0], enabled }] } }));
    try {
        await turn(false);
        station.generator.kick();
        await quiet(station);
        t.is(station.titles(), 0);
        await turn(true);
        station.generator.kick();
        await quiet(station);
        t.is(station.titles(), 1);
    }
    finally {
        await station.stop();
    }
});
test('Generator wakes when a job ends', async (t) => {
    let attempts = 0;
    const station = await radio(() => {
        if (1 === ++attempts) {
            throw new Failure('busy');
        }
        return makeValidMpegFrame();
    }, { prompts: ['rain'] });
    try {
        station.generator.kick();
        await quiet(station);
        t.is(attempts, 2);
        t.is(station.ready(), 1);
    }
    finally {
        await station.stop();
    }
});
test('Generator ends its wait when the last listener leaves', async (t) => {
    const station = await radio(() => makeValidMpegFrame(), { prompts: ['rain'] });
    try {
        station.generator.kick();
        await quiet(station);
        t.true(station.generator.generating);
        station.leave();
        await until(() => !station.generator.generating);
        t.false(station.generator.generating);
        station.generator.kick();
        t.false(station.generator.generating);
    }
    finally {
        await station.stop();
    }
});
test('Generator reports each saved song once, and a rejected one not at all', async (t) => {
    const station = await radio((title) => {
        if ('Song1' === title) {
            throw new Rejection('refused');
        }
        return makeValidMpegFrame();
    });
    try {
        station.generator.kick();
        await quiet(station);
        t.is(station.titles(), 2);
        t.is(station.ready(), 1);
    }
    finally {
        await station.stop();
    }
});
test('Generator keeps the queued songs of a rejected theme for its next turn', async (t) => {
    const calls = [];
    let release = () => { };
    const hold = new Promise((resolve) => { release = resolve; });
    const station = await radio(async (title) => {
        calls.push(title);
        await hold;
        if ('Song1' === title) {
            throw new Rejection('refused');
        }
        return makeValidMpegFrame();
    }, { lookahead: 4 });
    try {
        station.generator.kick();
        await until(() => 4 === station.titles());
        await quiet(station);
        release();
        await quiet(station);
        t.deepEqual(station.themes, ['rain', 'sun', 'rain', 'sun', 'sun', 'sun']);
        t.deepEqual(calls, ['Song1', 'Song2', 'Song4', 'Song5', 'Song6']);
        t.is(await fs.readFile(song(station, rain, 2, 'txt'), 'utf8'), 'Song3\n\n[verse]\nla');
        await play(station, sun);
        await quiet(station);
        t.deepEqual(calls.slice(5), ['Song7', 'Song3']);
    }
    finally {
        release();
        await station.stop();
    }
});
test('Generator asks once per theme in each round of rejections, with songs queued ahead', async (t) => {
    const rounds = [];
    const station = await radio((title) => {
        (rounds[station.sleeps.filter((ms) => 30000 === ms).length] ??= []).push(station.themes[Number(title.slice(4)) - 1]);
        throw new Rejection('refused');
    }, { lookahead: 6 });
    try {
        station.generator.kick();
        await until(() => 6 <= rounds.length);
        t.deepEqual(rounds.slice(0, 5).map((round) => round.toSorted()), Array.from({ length: 5 }, () => ['rain', 'sun']));
    }
    finally {
        await station.stop();
    }
});
//# sourceMappingURL=generator.test.js.map