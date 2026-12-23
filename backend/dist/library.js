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
    async has(bKey, tKey, index, extension) {
        return fs.access(this.pathFor(bKey, tKey, index, extension)).then(() => true, () => false);
    }
    async countReady(bKey, tKey, lastPlayed) {
        const prefix = bKey + '_' + tKey + '_';
        const suffix = /^[0-9]{5}\.mp3$/;
        const files = await fs.readdir(this._directory).catch(() => []);
        return files.filter((file) => file.startsWith(prefix) && suffix.test(file.slice(prefix.length)) && parseInt(file.slice(prefix.length), 10) > lastPlayed).length;
    }
}
//# sourceMappingURL=library.js.map