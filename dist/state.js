import { promises as fs } from 'node:fs';
export class StateStore {
    _path;
    _entries;
    _playCursor;
    _totalPlays;
    constructor(path) {
        this._path = path;
        this._entries = {};
        this._playCursor = undefined;
        this._totalPlays = 0;
    }
    async load() {
        let returnValue;
        try {
            const content = await fs.readFile(this._path, 'utf8');
            const data = JSON.parse(content);
            if ('object' === typeof data && null !== data) {
                const typed = data;
                if ('object' === typeof typed.entries && null !== typed.entries) {
                    this._entries = typed.entries;
                }
                else {
                    this._entries = {};
                }
                if ('object' === typeof typed.playCursor && null !== typed.playCursor) {
                    const raw = typed.playCursor;
                    if ('string' === typeof raw.bandKey && 'string' === typeof raw.themeKey && 'number' === typeof raw.position) {
                        this._playCursor = {
                            bandKey: raw.bandKey,
                            themeKey: raw.themeKey,
                            position: raw.position
                        };
                    }
                    else {
                        this._playCursor = undefined;
                    }
                }
                else {
                    this._playCursor = undefined;
                }
                if ('number' === typeof typed.totalPlays && typed.totalPlays >= 0) {
                    this._totalPlays = typed.totalPlays;
                }
                else {
                    this._totalPlays = 0;
                }
            }
            else {
                this._entries = {};
                this._playCursor = undefined;
                this._totalPlays = 0;
            }
        }
        catch (error) {
            this._entries = {};
            this._playCursor = undefined;
            this._totalPlays = 0;
        }
        return returnValue;
    }
    slotPlays(bKey, tKey) {
        let returnValue = 0;
        const entry = this._entries[bKey];
        if (undefined !== entry) {
            const slot = entry.themes[tKey];
            if (undefined !== slot) {
                returnValue = slot.lastPlayedIndex;
            }
        }
        return returnValue;
    }
    entryPlays(bKey) {
        let returnValue = 0;
        const entry = this._entries[bKey];
        if (undefined !== entry) {
            const themeKeys = Object.keys(entry.themes);
            for (let iL1 = 0; iL1 < themeKeys.length; iL1++) {
                const slot = entry.themes[themeKeys[iL1]];
                returnValue = returnValue + slot.lastPlayedIndex;
            }
        }
        return returnValue;
    }
    async setLastPlayedIndex(bKey, tKey, index) {
        const stateEntry = this._ensure(bKey);
        let slot = stateEntry.themes[tKey];
        if (undefined === slot) {
            slot = { lastPlayedIndex: index };
        }
        else {
            slot.lastPlayedIndex = index;
        }
        stateEntry.themes[tKey] = slot;
        await this._sync();
    }
    getCursor() {
        return this._playCursor;
    }
    async setCursor(bandKey, themeKey, position) {
        this._playCursor = { bandKey, themeKey, position };
        await this._sync();
    }
    async resetSlot(bKey, tKey) {
        const entry = this._entries[bKey];
        if (undefined !== entry) {
            const slot = entry.themes[tKey];
            if (undefined !== slot) {
                slot.lastPlayedIndex = 0;
            }
        }
        await this._sync();
    }
    async reset(bKey) {
        if (undefined === bKey) {
            const bandKeys = Object.keys(this._entries);
            for (let iL1 = 0; iL1 < bandKeys.length; iL1++) {
                const key = bandKeys[iL1];
                const entry = this._entries[key];
                const themeKeys = Object.keys(entry.themes);
                for (let iL2 = 0; iL2 < themeKeys.length; iL2++) {
                    entry.themes[themeKeys[iL2]].lastPlayedIndex = 0;
                }
            }
            this._playCursor = undefined;
        }
        else {
            const entry = this._entries[bKey];
            if (undefined !== entry) {
                const themeKeys = Object.keys(entry.themes);
                for (let iL1 = 0; iL1 < themeKeys.length; iL1++) {
                    entry.themes[themeKeys[iL1]].lastPlayedIndex = 0;
                }
            }
        }
        await this._sync();
    }
    get totalPlays() {
        return this._totalPlays;
    }
    async incrementTotalPlays() {
        this._totalPlays = this._totalPlays + 1;
        await this._sync();
    }
    async resetTotalPlays() {
        this._totalPlays = 0;
        await this._sync();
    }
    _ensure(bKey) {
        let returnValue = this._entries[bKey];
        if (undefined === returnValue) {
            returnValue = {
                themes: {}
            };
            this._entries[bKey] = returnValue;
        }
        return returnValue;
    }
    async _sync() {
        const tmpPath = this._path + '.tmp';
        const serializable = { entries: this._entries, totalPlays: this._totalPlays };
        if (undefined !== this._playCursor) {
            serializable.playCursor = this._playCursor;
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