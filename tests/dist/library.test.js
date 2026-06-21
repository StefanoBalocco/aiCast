import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Library } from '#dist/library.js';
import { Keys } from '#dist/keys.js';
test('fileStem formats correctly', (t) => {
    const sA = Keys.bandKey('dark pop', 'en');
    const lA = Keys.themeKey('rain');
    const name = Library.fileStem(sA, lA, 1);
    t.true(name.includes(sA));
    t.true(name.includes(lA));
    t.true(name.endsWith('_00001'));
});
test('scanIndexes filters by Keys.bandKey and Keys.themeKey', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-lib-'));
    try {
        const libDir = path.join(tmpDir, 'library');
        await fs.mkdir(libDir);
        const sA = Keys.bandKey('dark pop', 'en');
        const lA = Keys.themeKey('rain');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 1) + '.mp3'), 'data');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 3) + '.mp3'), 'data');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, 'instrumental', 1) + '.mp3'), 'data');
        await fs.writeFile(path.join(libDir, 'garbage.mp3'), 'data');
        const library = new Library(libDir);
        const indexes = await library.scanIndexes(sA, lA);
        t.deepEqual(indexes, new Set([1, 3]));
        const instIndexes = await library.scanIndexes(sA, 'instrumental');
        t.deepEqual(instIndexes, new Set([1]));
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('nextReady returns smallest index > lastPlayed', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-lib-'));
    try {
        const libDir = path.join(tmpDir, 'library');
        await fs.mkdir(libDir);
        const sA = Keys.bandKey('dark pop', 'en');
        const lA = Keys.themeKey('rain');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 1) + '.mp3'), 'data');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 3) + '.mp3'), 'data');
        const library = new Library(libDir);
        const next1 = await library.nextReady(sA, lA, 0);
        t.is(next1, 1);
        const next2 = await library.nextReady(sA, lA, 1);
        t.is(next2, 3);
        const next3 = await library.nextReady(sA, lA, 3);
        t.is(next3, undefined);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('allocateIndex finds smallest n > lastPlayed not in scanIndexes', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-lib-'));
    try {
        const libDir = path.join(tmpDir, 'library');
        await fs.mkdir(libDir);
        const sA = Keys.bandKey('dark pop', 'en');
        const lA = Keys.themeKey('rain');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 1) + '.mp3'), 'data');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 3) + '.mp3'), 'data');
        const library = new Library(libDir);
        const alloc1 = await library.allocateIndex(sA, lA, 0);
        t.is(alloc1, 2);
        const alloc2 = await library.allocateIndex(sA, lA, 1);
        t.is(alloc2, 2);
        const alloc3 = await library.allocateIndex(sA, lA, 3);
        t.is(alloc3, 4);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('countReady counts files after lastPlayed', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-lib-'));
    try {
        const libDir = path.join(tmpDir, 'library');
        await fs.mkdir(libDir);
        const sA = Keys.bandKey('dark pop', 'en');
        const lA = Keys.themeKey('rain');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 1) + '.mp3'), 'data');
        await fs.writeFile(path.join(libDir, Library.fileStem(sA, lA, 3) + '.mp3'), 'data');
        const library = new Library(libDir);
        const count1 = await library.countReady(sA, lA, 0);
        t.is(count1, 2);
        const count2 = await library.countReady(sA, lA, 1);
        t.is(count2, 1);
        const count3 = await library.countReady(sA, lA, 3);
        t.is(count3, 0);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
//# sourceMappingURL=library.test.js.map