import * as fs from 'node:fs/promises';
import { Scheduler } from './scheduler.js';
import { Keys } from './keys.js';
import { LlmClient } from './llm.js';
import { AudioClientFactory } from './acestep.js';
import { AudioEncoding } from './encode.js';
import { Mp3 } from './mp3.js';
import MP3Tag from 'mp3tag.js';
import { Log } from './log.js';
import { AsyncQueue } from './queue.js';
export class Generator {
    _configStore;
    _stateStore;
    _library;
    _fetchImpl;
    _hasListeners;
    _onSongReady;
    _sleep;
    _llmFactory;
    _audioFactory;
    _llmQueue;
    _audioQueue;
    _generating;
    _plannedKeys;
    constructor(deps) {
        this._configStore = deps.configStore;
        this._stateStore = deps.stateStore;
        this._library = deps.library;
        this._fetchImpl = deps.fetchImpl;
        this._hasListeners = deps.hasListeners;
        this._onSongReady = deps.onSongReady;
        this._sleep = deps.sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this._llmFactory = deps.llmFactory ?? ((config, fetchImpl) => new LlmClient(config, fetchImpl));
        this._audioFactory = deps.audioFactory ?? AudioClientFactory.create;
        this._llmQueue = deps.llmQueue ?? new AsyncQueue();
        this._audioQueue = deps.audioQueue ?? new AsyncQueue();
        this._generating = false;
        this._plannedKeys = new Set();
    }
    get generating() {
        return this._generating;
    }
    get llmQueue() {
        return this._llmQueue;
    }
    get audioQueue() {
        return this._audioQueue;
    }
    async readyCount() {
        let returnValue = 0;
        const config = this._configStore.config;
        const slots = Scheduler.activeSlots(config);
        const cL1 = slots.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const slot = slots[iL1];
            const plays = this._stateStore.slotPlays(slot.bandKey, slot.themeKey);
            const ready = await this._library.countReady(slot.bandKey, slot.themeKey, plays);
            returnValue += ready;
        }
        return returnValue;
    }
    kick() {
        if (this._generating) {
        }
        else {
            this._generating = true;
            void this._loop();
        }
    }
    _plannedCountForSlot(bandKey, themeKey) {
        let returnValue = 0;
        const prefix = bandKey + '_' + themeKey + '_';
        for (const key of this._plannedKeys) {
            if (key.startsWith(prefix)) {
                returnValue = returnValue + 1;
            }
        }
        return returnValue;
    }
    async _loop() {
        let run = true;
        while (run) {
            const listening = this._hasListeners();
            if (listening) {
                const slots = Scheduler.activeSlots(this._configStore.config);
                if (0 === slots.length) {
                    await this._sleep(1000);
                }
                else {
                    const config = this._configStore.config;
                    const ready = await this.readyCount();
                    const inFlight = this._plannedKeys.size;
                    Log.line('generator', `listeners=yes ready=${ready} inflight=${inFlight}/${config.generation.lookahead}`);
                    try {
                        const plannedKey = await this._scheduleOne();
                        if (undefined !== plannedKey) {
                            this._onSongReady();
                        }
                        else {
                            await this._sleep(1000);
                        }
                    }
                    catch (error) {
                        console.error('Generation error:', error);
                        await this._sleep(30000);
                    }
                }
            }
            else {
                run = false;
            }
        }
        Log.line('generator', 'loop idle');
        this._generating = false;
    }
    async _scheduleOne() {
        let returnValue;
        let failureMessage;
        const config = this._configStore.config;
        const slots = Scheduler.activeSlots(config);
        if (0 === slots.length) {
            failureMessage = 'no enabled themes';
        }
        if (!failureMessage) {
            const cursor = this._stateStore.getCursor();
            let start = Scheduler.startAfterCursor(slots, cursor);
            const cL2 = slots.length;
            for (let iL2 = 0; iL2 < cL2; iL2++) {
                const pos = (start + iL2) % slots.length;
                const slot = slots[pos];
                if (undefined === slot.prompt) {
                    const deleted = await this._library.deleteTxtOrphans(slot.bandKey, slot.themeKey);
                    if (0 < deleted.length) {
                        Log.line('generator', `deleted ${deleted.length} orphan instrumental .txt file(s) at index(es) ${deleted.join(', ')}`);
                    }
                }
                else {
                    const plays = this._stateStore.slotPlays(slot.bandKey, slot.themeKey);
                    const orphans = await this._library.findOrphans(slot.bandKey, slot.themeKey);
                    let orphanFound = false;
                    const cL3 = orphans.length;
                    for (let iL3 = 0; iL3 < cL3; iL3++) {
                        const orphanIndex = orphans[iL3];
                        if (orphanIndex <= plays || orphanFound) {
                        }
                        else {
                            const jobKey = `${slot.bandKey}_${slot.themeKey}_${orphanIndex}`;
                            if (!this._plannedKeys.has(jobKey)) {
                                Log.line('generator', `orphan .txt found at index ${orphanIndex}, enqueueing audio`);
                                this._plannedKeys.add(jobKey);
                                this._audioQueue.run(jobKey, async () => {
                                    try {
                                        await this._generateAudioForIndex(slot, orphanIndex);
                                        this._onSongReady();
                                    }
                                    finally {
                                        this._plannedKeys.delete(jobKey);
                                    }
                                }).catch((_error) => { });
                                returnValue = jobKey;
                                orphanFound = true;
                            }
                        }
                    }
                }
            }
            if (undefined === returnValue) {
                let targetSlot;
                const slotCount = slots.length;
                const lookahead = config.generation.lookahead;
                for (let iL2 = 0; iL2 < lookahead && undefined === targetSlot; iL2++) {
                    const pos = (start + iL2) % slotCount;
                    const slot = slots[pos];
                    const plays = this._stateStore.slotPlays(slot.bandKey, slot.themeKey);
                    const ready = await this._library.countReady(slot.bandKey, slot.themeKey, plays);
                    const have = ready + this._plannedCountForSlot(slot.bandKey, slot.themeKey);
                    const round = Math.floor(iL2 / slotCount);
                    if (have <= round) {
                        targetSlot = slot;
                    }
                }
                if (undefined !== targetSlot) {
                    const band = this._configStore.entryForBandKey(targetSlot.bandKey);
                    if (band) {
                        Log.line('generator', `generating "${band.prompt}" (${band.language ?? Keys.defaultLanguage}), prompt=${targetSlot.prompt ?? '[instrumental]'}`);
                        let bandName = this._configStore.bandNameOf(targetSlot.bandKey) ?? '';
                        if (!bandName) {
                            const bkJobKey = `bandName_${targetSlot.bandKey}`;
                            bandName = await this._llmQueue.run(bkJobKey, async () => {
                                const llm = this._llmFactory(config.text, this._fetchImpl);
                                const generatedName = await llm.bandName(band.prompt, band.language ?? Keys.defaultLanguage);
                                await this._configStore.setBandName(band, generatedName);
                                return generatedName;
                            });
                        }
                        const playsCount = this._stateStore.slotPlays(targetSlot.bandKey, targetSlot.themeKey);
                        const index = await this._library.allocateIndex(targetSlot.bandKey, targetSlot.themeKey, playsCount);
                        if (targetSlot.prompt) {
                            const llmKey = `llm_song_${targetSlot.bandKey}_${targetSlot.themeKey}_${index}`;
                            const llmDuration = targetSlot.audioDuration ?? config.generation.audioDuration;
                            const song = await this._llmQueue.run(llmKey, async () => {
                                const llm = this._llmFactory(config.text, this._fetchImpl);
                                return llm.song(band.prompt, band.language ?? Keys.defaultLanguage, targetSlot.prompt, llmDuration);
                            });
                            const normalizedTitle = song.title.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
                            const normalizedLyrics = song.lyrics.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
                            const txtPath = this._library.pathFor(targetSlot.bandKey, targetSlot.themeKey, index, 'txt');
                            await fs.writeFile(txtPath, normalizedTitle + '\n\n' + normalizedLyrics);
                            const audioKey = `${targetSlot.bandKey}_${targetSlot.themeKey}_${index}`;
                            this._plannedKeys.add(audioKey);
                            this._audioQueue.run(audioKey, async () => {
                                try {
                                    await this._generateAudioForIndex(targetSlot, index, normalizedTitle, normalizedLyrics);
                                    this._onSongReady();
                                }
                                finally {
                                    this._plannedKeys.delete(audioKey);
                                }
                            }).catch((_error) => { });
                            returnValue = audioKey;
                        }
                        else {
                            const llmKey = `llm_song_${targetSlot.bandKey}_${targetSlot.themeKey}_${index}`;
                            const llmDuration = targetSlot.audioDuration ?? config.generation.audioDuration;
                            const song = await this._llmQueue.run(llmKey, async () => {
                                const llm = this._llmFactory(config.text, this._fetchImpl);
                                return llm.song(band.prompt, band.language ?? Keys.defaultLanguage, undefined, llmDuration);
                            });
                            const audioKey = `${targetSlot.bandKey}_${targetSlot.themeKey}_${index}`;
                            this._plannedKeys.add(audioKey);
                            this._audioQueue.run(audioKey, async () => {
                                try {
                                    await this._generateAudioForIndex(targetSlot, index, song.title);
                                    this._onSongReady();
                                }
                                finally {
                                    this._plannedKeys.delete(audioKey);
                                }
                            }).catch((_error) => { });
                            returnValue = audioKey;
                        }
                    }
                    else {
                        failureMessage = 'unknown band for theme';
                    }
                }
            }
        }
        if (failureMessage) {
            throw new Error(failureMessage);
        }
        return returnValue;
    }
    async _generateAudioForIndex(slot, index, title, lyrics) {
        const config = this._configStore.config;
        let failureMessage;
        const band = this._configStore.entryForBandKey(slot.bandKey);
        if (band) {
            let bandName = this._configStore.bandNameOf(slot.bandKey) ?? '';
            if (!bandName) {
                const bkJobKey = `bandName_${slot.bandKey}`;
                bandName = await this._llmQueue.run(bkJobKey, async () => {
                    const llm = this._llmFactory(config.text, this._fetchImpl);
                    const generatedName = await llm.bandName(band.prompt, band.language ?? Keys.defaultLanguage);
                    await this._configStore.setBandName(band, generatedName);
                    return generatedName;
                });
            }
            if (slot.prompt) {
                if (undefined === title || undefined === lyrics) {
                    const txtPath = this._library.pathFor(slot.bandKey, slot.themeKey, index, 'txt');
                    const txtContent = await fs.readFile(txtPath, 'utf8');
                    const lines = txtContent.split('\n');
                    lines.find((item, index) => {
                        let returnValue = !!item;
                        if (returnValue) {
                            lines.slice(index + 1).find((innerItem, innerIndex) => {
                                if (!innerItem) {
                                    const tmpValue = lines.slice(index + innerIndex + 2).join('\n').trim();
                                    if (tmpValue) {
                                        title = item;
                                        lyrics = tmpValue;
                                    }
                                }
                                return !innerItem;
                            });
                        }
                        return returnValue;
                    });
                    if (!title || !lyrics) {
                        failureMessage = 'Invalid saved lyrics text';
                    }
                }
            }
            if (!failureMessage) {
                const audioLyrics = lyrics;
                const requestTitle = title;
                const duration = slot.audioDuration ?? config.generation.audioDuration;
                const seed = Math.floor(Math.random() * 0x100000000);
                const audioClient = this._audioFactory(config.audio, this._fetchImpl);
                const audioRequest = {
                    prompt: band.prompt + '. Title: "' + requestTitle + '"',
                    lyrics: audioLyrics,
                    vocalLanguage: audioLyrics ? (band.language ?? Keys.defaultLanguage) : undefined,
                    audioDuration: duration,
                    inferenceSteps: config.generation.inferenceSteps,
                    seed: seed,
                    quality: config.generation.quality
                };
                let audio = await audioClient.generate(audioRequest);
                const kind = AudioEncoding.sniff(audio);
                if ('mp3' !== kind) {
                    failureMessage = 'Backend did not return MP3';
                }
                if (!failureMessage) {
                    const year = String(new Date().getFullYear());
                    const comment = 'seed: ' + String(seed);
                    const id3Length = Mp3.audioDataOffset(audio);
                    const audioData = audio.subarray(id3Length);
                    const mp3 = new MP3Tag(audioData);
                    mp3.tags.title = requestTitle;
                    mp3.tags.artist = bandName;
                    mp3.tags.year = year;
                    mp3.tags.comment = comment;
                    mp3.tags.v2 = {};
                    mp3.tags.v2.TIT2 = requestTitle;
                    mp3.tags.v2.TPE1 = bandName;
                    mp3.tags.v2.TYER = year;
                    mp3.tags.v2.COMM = [{ language: 'eng', descriptor: '', text: comment }];
                    if (audioLyrics) {
                        mp3.tags.v2.USLT = [{ language: 'eng', descriptor: '', text: audioLyrics }];
                    }
                    const saved = mp3.save({
                        id3v1: { include: false },
                        id3v2: { include: true, version: 3, padding: 0 }
                    });
                    if (mp3.error) {
                        failureMessage = `mp3tag.js save failed: ${mp3.error}`;
                    }
                    if (!failureMessage) {
                        let tagged;
                        if (Buffer.isBuffer(saved)) {
                            tagged = saved;
                        }
                        else {
                            tagged = Buffer.from(new Uint8Array(saved));
                        }
                        const basePath = this._library.pathFor(slot.bandKey, slot.themeKey, index, '').slice(0, -1);
                        const mp3Path = basePath + '.mp3';
                        const mp3TmpPath = mp3Path + '.part';
                        await fs.writeFile(mp3TmpPath, tagged);
                        await fs.rename(mp3TmpPath, mp3Path);
                    }
                }
            }
        }
        else {
            failureMessage = 'unknown band for theme';
        }
        if (failureMessage) {
            throw new Error(failureMessage);
        }
    }
}
//# sourceMappingURL=generator.js.map