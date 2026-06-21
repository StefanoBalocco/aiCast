import { promises as fs } from 'node:fs';
export class Library {
    _directory;
    constructor(directory) {
        this._directory = directory;
    }
    static fileStem(bKey, tKey, index) {
        return bKey + '_' + tKey + '_' + String(index).padStart(5, '0');
    }
    pathFor(bKey, tKey, index, extension) {
        return this._directory + '/' + Library.fileStem(bKey, tKey, index) + '.' + extension;
    }
    async scanIndexes(bKey, tKey) {
        let returnValue = new Set();
        try {
            const files = await fs.readdir(this._directory);
            const pattern = /^([0-9a-f]{32})_([0-9a-f]{32}|instrumental)_([0-9]{5})\.mp3$/;
            for (let iL1 = 0; iL1 < files.length; iL1++) {
                const file = files[iL1];
                const match = file.match(pattern);
                if (null !== match) {
                    const bk = match[1];
                    const tk = match[2];
                    const indexStr = match[3];
                    if (bk === bKey && tk === tKey) {
                        const index = parseInt(indexStr, 10);
                        returnValue.add(index);
                    }
                }
            }
        }
        catch (error) {
        }
        return returnValue;
    }
    async scanTxtIndexes(bKey, tKey) {
        let returnValue = new Set();
        try {
            const files = await fs.readdir(this._directory);
            const pattern = /^([0-9a-f]{32})_([0-9a-f]{32}|instrumental)_([0-9]{5})\.txt$/;
            for (let iL1 = 0; iL1 < files.length; iL1++) {
                const file = files[iL1];
                const match = file.match(pattern);
                if (null !== match) {
                    const bk = match[1];
                    const tk = match[2];
                    const indexStr = match[3];
                    if (bk === bKey && tk === tKey) {
                        const index = parseInt(indexStr, 10);
                        returnValue.add(index);
                    }
                }
            }
        }
        catch (error) {
        }
        return returnValue;
    }
    async nextReady(bKey, tKey, lastPlayed) {
        let returnValue;
        const indexes = await this.scanIndexes(bKey, tKey);
        let best = Number.POSITIVE_INFINITY;
        const values = [...indexes];
        const cL1 = values.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const index = values[iL1];
            if (index > lastPlayed && index < best) {
                best = index;
                returnValue = index;
            }
        }
        return returnValue;
    }
    async countReady(bKey, tKey, lastPlayed) {
        let returnValue = 0;
        const indexes = await this.scanIndexes(bKey, tKey);
        const values = [...indexes];
        const cL1 = values.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const index = values[iL1];
            if (index > lastPlayed) {
                returnValue = returnValue + 1;
            }
        }
        return returnValue;
    }
    async allocateIndex(bKey, tKey, lastPlayed) {
        let returnValue = lastPlayed + 1;
        const mp3Indexes = await this.scanIndexes(bKey, tKey);
        const txtIndexes = await this.scanTxtIndexes(bKey, tKey);
        const occupied = new Set([...mp3Indexes, ...txtIndexes]);
        let candidate = lastPlayed + 1;
        const cL1 = lastPlayed + 10000;
        let found = false;
        for (let iL1 = candidate; iL1 < cL1 && !found; iL1++) {
            if (!occupied.has(iL1)) {
                returnValue = iL1;
                found = true;
            }
        }
        return returnValue;
    }
    async hasMp3(bKey, tKey, index) {
        let returnValue = false;
        const mp3Path = this.pathFor(bKey, tKey, index, 'mp3');
        try {
            await fs.access(mp3Path);
            returnValue = true;
        }
        catch (error) {
            returnValue = false;
        }
        return returnValue;
    }
    async hasTxt(bKey, tKey, index) {
        let returnValue = false;
        const txtPath = this.pathFor(bKey, tKey, index, 'txt');
        try {
            await fs.access(txtPath);
            returnValue = true;
        }
        catch (error) {
            returnValue = false;
        }
        return returnValue;
    }
    async findOrphans(bKey, tKey) {
        let returnValue = [];
        try {
            const txtIndexes = await this.scanTxtIndexes(bKey, tKey);
            const mp3Indexes = await this.scanIndexes(bKey, tKey);
            const values = [...txtIndexes];
            const cL1 = values.length;
            for (let iL1 = 0; iL1 < cL1; iL1++) {
                const index = values[iL1];
                if (!mp3Indexes.has(index)) {
                    returnValue.push(index);
                }
            }
            returnValue.sort((a, b) => a - b);
        }
        catch (error) {
        }
        return returnValue;
    }
    async deleteTxtOrphans(bKey, tKey) {
        let returnValue = [];
        const orphans = await this.findOrphans(bKey, tKey);
        for (let iL1 = 0; iL1 < orphans.length; iL1++) {
            const index = orphans[iL1];
            const txtPath = this.pathFor(bKey, tKey, index, 'txt');
            try {
                await fs.unlink(txtPath);
                returnValue.push(index);
            }
            catch (error) {
            }
        }
        return returnValue;
    }
}
//# sourceMappingURL=library.js.map