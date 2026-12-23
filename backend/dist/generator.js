import * as fs from 'node:fs/promises';
import { Library } from './library.js';
import { Scheduler } from './scheduler.js';
import { Keys } from './keys.js';
import { AudioClientFactory } from './audio-factory.js';
import { AudioEncoding } from './encode.js';
import MP3Tag from 'mp3tag.js';
import CodecParser from 'codec-parser';
import { Failure, Rejection } from './failure.js';
import { Log } from './log.js';
import { Reports } from './reports.js';
import { AsyncQueue } from './queue.js';
export class Generator {
    static _retryDelay = 30000;
    _configStore;
    _stateStore;
    _library;
    _fetchImpl;
    _hasListeners;
    _onSongReady;
    _sleep;
    _llm;
    _audioFactory;
    _llmQueue;
    _audioQueue;
    _generating;
    _wake;
    _plannedKeys;
    _audioError;
    _themeErrors;
    _passedOver;
    constructor(deps) {
        this._configStore = deps.configStore;
        this._stateStore = deps.stateStore;
        this._library = deps.library;
        this._fetchImpl = deps.fetchImpl;
        this._hasListeners = deps.hasListeners;
        this._onSongReady = deps.onSongReady;
        this._sleep = deps.sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this._llm = deps.llm;
        this._audioFactory = deps.audioFactory ?? AudioClientFactory.create;
        this._llmQueue = deps.llmQueue ?? new AsyncQueue();
        this._audioQueue = deps.audioQueue ?? new AsyncQueue();
        this._generating = false;
        this._wake = Promise.withResolvers();
        this._plannedKeys = new Set();
        this._themeErrors = [];
        this._passedOver = new Map();
    }
    get generating() {
        return this._generating;
    }
    get audioError() {
        return this._audioError;
    }
    get themeErrors() {
        return this._themeErrors.filter((entry) => -1 !== Scheduler.configPosition(this._configStore.config, entry.band, entry.themeKey));
    }
    clearThemeErrors() {
        this._themeErrors = [];
    }
    clearAudioError() {
        this._audioError = undefined;
    }
    get llmQueue() {
        return this._llmQueue;
    }
    get audioQueue() {
        return this._audioQueue;
    }
    async readyCount() {
        let returnValue = 0;
        for (const slot of Scheduler.activeSlots(this._configStore.config)) {
            const plays = this._stateStore.slotPlays(slot.bandKey, slot.themeKey);
            const ready = await this._library.countReady(slot.bandKey, slot.themeKey, plays);
            returnValue += ready;
        }
        return returnValue;
    }
    kick() {
        if (this._generating) {
            this._wake.resolve();
        }
        else if (this._hasListeners()) {
            this._generating = true;
            void this._loop();
        }
    }
    async _loop() {
        while (this._hasListeners()) {
            this._wake = Promise.withResolvers();
            Log.line('generator', `listeners=yes ready=${await this.readyCount()} inflight=${this._plannedKeys.size}/${this._configStore.config.generation.lookahead}`);
            try {
                if (!await this._scheduleOne()) {
                    await this._wake.promise;
                }
            }
            catch (error) {
                Log.line('generator', `generation cycle failed: ${Failure.describe(error)}`);
                await this._sleep(Generator._retryDelay);
            }
        }
        Log.line('generator', 'loop idle');
        this._generating = false;
    }
    async _scheduleOne() {
        let returnValue = false;
        const config = this._configStore.config;
        const ordered = Scheduler.fromCursor(config, Scheduler.activeSlots(config), this._stateStore.getCursor());
        const planned = new Set(this._plannedKeys);
        let open = ordered.filter((slot) => !this._isPassedOver(slot));
        if (0 === open.length) {
            this._passedOver.clear();
            open = ordered;
        }
        const plays = open.map((slot) => this._stateStore.slotPlays(slot.bandKey, slot.themeKey));
        const lookahead = 0 === open.length ? 0 : config.generation.lookahead;
        let targetSlot;
        let index = 0;
        for (let position = 0; position < lookahead && !targetSlot; position++) {
            const turn = position % open.length;
            const slot = open[turn];
            index = plays[turn] + 1 + Math.floor(position / open.length);
            if (!planned.has(Library.fileStem(slot.bandKey, slot.themeKey, index)) && !await this._library.has(slot.bandKey, slot.themeKey, index, 'mp3')) {
                targetSlot = slot;
            }
        }
        if (targetSlot) {
            if (!await this._library.has(targetSlot.bandKey, targetSlot.themeKey, index, 'txt')) {
                await this._writeText(targetSlot, index);
            }
            this._enqueueAudio(targetSlot, index);
            returnValue = true;
        }
        return returnValue;
    }
    async _writeText(slot, index) {
        const band = this._configStore.entryForBandKey(slot.bandKey);
        if (!band) {
            throw new Failure('unknown band for theme');
        }
        Log.line('generator', 'generating');
        await this._bandName(band);
        const llmKey = `llm_song_${slot.bandKey}_${slot.themeKey}_${index}`;
        const llmDuration = slot.audioDuration ?? this._configStore.config.generation.audioDuration;
        const song = await this._llmQueue.run(llmKey, async () => this._client().song(band.style, band.language ?? Keys.defaultLanguage, slot.prompt, llmDuration));
        const txtPath = this._library.pathFor(slot.bandKey, slot.themeKey, index, 'txt');
        const txtContent = [song.title, song.lyrics ?? ''].map((part) => part.replace(/\r\n?/g, '\n').trim()).join('\n\n').trim();
        await fs.writeFile(txtPath + '.part', txtContent);
        await fs.rename(txtPath + '.part', txtPath);
    }
    _client() {
        const returnValue = this._llm();
        if (!returnValue) {
            throw new Failure('no enabled text service with a model');
        }
        return returnValue;
    }
    async _bandName(band) {
        if (!this._configStore.nameOf(band.id)) {
            await this._llmQueue.run(`bandName_${band.id}`, async () => {
                const name = await this._client().bandName(band.style, band.language ?? Keys.defaultLanguage);
                await this._configStore.setNameIfEmpty(band.id, name);
            });
        }
        return this._configStore.nameOf(band.id) ?? '';
    }
    _enqueueAudio(slot, index) {
        const key = Library.fileStem(slot.bandKey, slot.themeKey, index);
        this._plannedKeys.add(key);
        void this._audioQueue.run(key, async () => {
            try {
                if (!this._isPassedOver(slot) && Scheduler.activeSlots(this._configStore.config).some((active) => active.bandKey === slot.bandKey && active.themeKey === slot.themeKey)) {
                    if (await this._generateAudioForIndex(slot, index)) {
                        this._onSongReady();
                    }
                }
            }
            catch (error) {
                Log.line('generator', `audio generation failed: ${Failure.describe(error)}`);
                await this._sleep(Generator._retryDelay);
            }
            finally {
                this._plannedKeys.delete(key);
                this.kick();
            }
        });
    }
    async _generateAudioForIndex(slot, index) {
        let returnValue = false;
        const config = this._configStore.config;
        let failureMessage;
        const band = this._configStore.entryForBandKey(slot.bandKey);
        if (band) {
            const bandName = await this._bandName(band);
            const txtPath = this._library.pathFor(slot.bandKey, slot.themeKey, index, 'txt');
            const lines = (await fs.readFile(txtPath, 'utf8')).trim().split('\n');
            const requestTitle = lines[0];
            const blankLine = lines.indexOf('');
            const audioLyrics = slot.prompt && 0 < blankLine ? lines.slice(blankLine + 1).join('\n').trim() : undefined;
            if (!requestTitle || (slot.prompt && !audioLyrics)) {
                failureMessage = 'Invalid saved lyrics text';
            }
            if (!failureMessage) {
                const duration = slot.audioDuration ?? config.generation.audioDuration;
                const seed = Math.floor(Math.random() * 0x100000000);
                const audioClient = this._audioFactory(config.audio, this._fetchImpl);
                const audioRequest = {
                    prompt: band.style + '. Title: "' + requestTitle + '"',
                    lyrics: audioLyrics ?? '[Instrumental]',
                    vocalLanguage: audioLyrics ? (band.language ?? Keys.defaultLanguage) : undefined,
                    audioDuration: duration,
                    inferenceSteps: config.generation.inferenceSteps,
                    seed: seed,
                    quality: config.generation.quality
                };
                let audioData;
                try {
                    audioData = Generator._mpegAudio(await audioClient.generate(audioRequest));
                }
                catch (error) {
                    this._audioError = Failure.describe(error);
                    if (!(error instanceof Rejection)) {
                        throw error;
                    }
                    await fs.rm(txtPath);
                    if (this._configStore.config.generation.disableRejectedThemes) {
                        await this._turnThemeOff(slot, requestTitle, error.category);
                        this._audioError = undefined;
                    }
                    else {
                        this._passOver(slot, requestTitle, error);
                    }
                }
                if (audioData) {
                    this._audioError = undefined;
                    await this._store(slot, index, audioData, { title: requestTitle, artist: bandName, lyrics: audioLyrics, seed });
                    returnValue = true;
                }
            }
        }
        else {
            failureMessage = 'unknown band for theme';
        }
        if (failureMessage) {
            throw new Failure(failureMessage);
        }
        return returnValue;
    }
    async _store(slot, index, audio, song) {
        const year = String(new Date().getFullYear());
        const comment = 'seed: ' + String(song.seed);
        const mp3 = new MP3Tag(audio);
        mp3.tags.title = song.title;
        mp3.tags.artist = song.artist;
        mp3.tags.year = year;
        mp3.tags.comment = comment;
        mp3.tags.v2 = {};
        mp3.tags.v2.TIT2 = song.title;
        mp3.tags.v2.TPE1 = song.artist;
        mp3.tags.v2.TYER = year;
        mp3.tags.v2.COMM = [{ language: 'eng', descriptor: '', text: comment }];
        if (song.lyrics) {
            mp3.tags.v2.USLT = [{ language: 'eng', descriptor: '', text: song.lyrics }];
        }
        const saved = mp3.save({
            id3v1: { include: false },
            id3v2: { include: true, version: 3, padding: 0 }
        });
        if (mp3.error) {
            throw new Failure('mp3tag.js save failed');
        }
        let tagged;
        if (Buffer.isBuffer(saved)) {
            tagged = saved;
        }
        else {
            tagged = Buffer.from(new Uint8Array(saved));
        }
        const mp3Path = this._library.pathFor(slot.bandKey, slot.themeKey, index, 'mp3');
        const mp3TmpPath = mp3Path + '.part';
        await fs.writeFile(mp3TmpPath, tagged);
        await fs.rename(mp3TmpPath, mp3Path);
    }
    async _turnThemeOff(slot, title, reason) {
        let disabled;
        try {
            disabled = await this._configStore.disableTheme(slot.bandKey, slot.themeKey);
        }
        catch (error) {
            throw new Failure(`saving the theme turned off failed: ${Failure.describe(error)}`);
        }
        if (disabled) {
            this._themeErrors = Reports.with(this._themeErrors, { band: slot.bandKey, themeKey: slot.themeKey, reason }, (entry) => Generator._themeId(entry.band, entry.themeKey));
            Log.line('generator', `theme off after "${Log.clean(title)}": ${reason}`);
        }
    }
    _passOver(slot, title, rejection) {
        this._passedOver.set(Generator._themeId(slot.bandKey, slot.themeKey), this._stateStore.getCursor());
        Log.line('generator', `song "${Log.clean(title)}" rejected, on to the next theme: ${rejection.category}`);
        if (Scheduler.activeSlots(this._configStore.config).every((active) => this._isPassedOver(active))) {
            this._passedOver.clear();
            throw rejection;
        }
    }
    _isPassedOver(slot) {
        const id = Generator._themeId(slot.bandKey, slot.themeKey);
        return this._passedOver.has(id) && this._passedOver.get(id) === this._stateStore.getCursor();
    }
    static _themeId(bandKey, themeKey) {
        return `${bandKey} ${themeKey}`;
    }
    static _mpegAudio(audio) {
        const parser = new CodecParser('audio/mpeg', { enableFrameCRC32: false });
        const frames = 'mp3' === AudioEncoding.sniff(audio) ? parser.parseAll(audio) : [];
        if (0 === frames.length) {
            throw new Failure('Backend did not return MP3');
        }
        return Buffer.concat(frames.map((frame) => Buffer.from(frame.data)));
    }
}
//# sourceMappingURL=generator.js.map