import { promises as fs } from 'node:fs';
import { Log } from './log.js';
export class StateStore {
    _path;
    _entries;
    _playCursor;
    _nextOverride;
    _totalPlays;
    _syncTail;
    constructor(path) {
        this._path = path;
        this._entries = {};
        this._totalPlays = 0;
        this._syncTail = Promise.resolve();
    }
    async load() {
        this._entries = {};
        this._playCursor = undefined;
        this._nextOverride = undefined;
        this._totalPlays = 0;
        try {
            const content = await fs.readFile(this._path, 'utf8');
            const data = JSON.parse(content);
            if ('object' === typeof data && data) {
                const typed = data;
                if ('object' === typeof typed.entries && typed.entries) {
                    this._entries = typed.entries;
                }
                let cursorReason;
                if (undefined === typed.playCursor) {
                }
                else if (!typed.playCursor || 'object' !== typeof typed.playCursor) {
                    cursorReason = 'non-object';
                }
                else {
                    const raw = typed.playCursor;
                    if (!('bandKey' in raw) || !('themeKey' in raw) || !('position' in raw)) {
                        cursorReason = 'missing fields';
                    }
                    else if ('string' !== typeof raw.bandKey || 'string' !== typeof raw.themeKey || 'number' !== typeof raw.position) {
                        cursorReason = 'invalid key types';
                    }
                    else if (!Number.isSafeInteger(raw.position) || 0 > raw.position) {
                        cursorReason = 'invalid position';
                    }
                    else {
                        this._playCursor = {
                            bandKey: raw.bandKey,
                            themeKey: raw.themeKey,
                            position: raw.position
                        };
                    }
                }
                if (cursorReason) {
                    Log.line('state', `ignoring invalid playCursor: ${cursorReason}`);
                }
                if ('object' === typeof typed.nextOverride && typed.nextOverride) {
                    const rawNext = typed.nextOverride;
                    if ('string' === typeof rawNext.bandKey && 'string' === typeof rawNext.themeKey) {
                        this._nextOverride = {
                            bandKey: rawNext.bandKey,
                            themeKey: rawNext.themeKey
                        };
                    }
                }
                if ('number' === typeof typed.totalPlays && typed.totalPlays >= 0) {
                    this._totalPlays = typed.totalPlays;
                }
            }
        }
        catch (error) {
        }
    }
    slotPlays(bKey, tKey) {
        return this._entries[bKey]?.themes[tKey]?.lastPlayedIndex ?? 0;
    }
    async setLastPlayedIndex(bKey, tKey, index) {
        (this._entries[bKey] ??= { themes: {} }).themes[tKey] = { lastPlayedIndex: index };
        await this._enqueueSync();
    }
    getCursor() {
        return this._playCursor;
    }
    async setCursor(bandKey, themeKey, position) {
        this._playCursor = { bandKey, themeKey, position };
        await this._enqueueSync();
    }
    getNext() {
        return this._nextOverride;
    }
    async setNext(bandKey, themeKey) {
        this._nextOverride = { bandKey, themeKey };
        await this._enqueueSync();
    }
    async clearNext() {
        this._nextOverride = undefined;
        await this._enqueueSync();
    }
    async clearNextIf(expected) {
        let returnValue = false;
        if (this._nextOverride && this._nextOverride.bandKey === expected.bandKey && this._nextOverride.themeKey === expected.themeKey) {
            this._nextOverride = undefined;
            await this._enqueueSync();
            returnValue = true;
        }
        return returnValue;
    }
    async resetSlot(bKey, tKey) {
        const slot = this._entries[bKey]?.themes[tKey];
        if (slot) {
            slot.lastPlayedIndex = 0;
        }
        await this._enqueueSync();
    }
    async reset(bKey) {
        const entries = undefined === bKey ? Object.values(this._entries) : [this._entries[bKey]];
        for (const entry of entries) {
            for (const slot of Object.values(entry?.themes ?? {})) {
                slot.lastPlayedIndex = 0;
            }
        }
        if (undefined === bKey) {
            this._playCursor = undefined;
            this._nextOverride = undefined;
        }
        await this._enqueueSync();
    }
    get totalPlays() {
        return this._totalPlays;
    }
    async incrementTotalPlays() {
        this._totalPlays = this._totalPlays + 1;
        await this._enqueueSync();
    }
    async resetTotalPlays() {
        this._totalPlays = 0;
        await this._enqueueSync();
    }
    _enqueueSync() {
        const job = this._syncTail.then(() => this._sync());
        this._syncTail = job.catch(() => { });
        return job;
    }
    async _sync() {
        const tmpPath = this._path + '.tmp';
        const serializable = { entries: this._entries, totalPlays: this._totalPlays };
        if (this._playCursor) {
            serializable.playCursor = this._playCursor;
        }
        if (this._nextOverride) {
            serializable.nextOverride = this._nextOverride;
        }
        await fs.writeFile(tmpPath, JSON.stringify(serializable, null, '\t'));
        try {
            await fs.rename(this._path, this._path + '.bak');
        }
        catch (error) {
        }
        await fs.rename(tmpPath, this._path);
    }
}
//# sourceMappingURL=state.js.map