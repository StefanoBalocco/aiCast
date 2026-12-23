import test from 'ava';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ConfigStore } from '#backend/config.js';
import { Keys } from '#backend/keys.js';
import { testBandId } from './fixtures.js';
test('load creates file with defaults on empty temp dir', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const store = new ConfigStore(configPath);
        await store.load();
        const stat = await fs.stat(configPath);
        t.true(stat.isFile());
        const content = await fs.readFile(configPath, 'utf8');
        const loaded = JSON.parse(content);
        t.is(loaded.stationName, ConfigStore.defaultConfig().stationName);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('save and load round-trip config', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const store1 = new ConfigStore(configPath);
        const config = ConfigStore.defaultConfig();
        config.stationName = 'Test Station';
        await store1.save(config);
        const store2 = new ConfigStore(configPath);
        await store2.load();
        t.is(store2.config.stationName, 'Test Station');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('save leaves no temp file', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const store = new ConfigStore(configPath);
        const config = ConfigStore.defaultConfig();
        await store.save(config);
        const files = await fs.readdir(tmpDir);
        t.false(files.some((f) => f.startsWith('config.json.tmp-')));
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('entryForBandKey returns matching band by id after load', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const config = ConfigStore.defaultConfig();
        const id = Keys.newId();
        config.bands = [{ id, style: 'dark pop', name: '', description: '', language: 'en' }];
        config.themes = [{ band: id, prompt: 'rain', enabled: true }];
        const store1 = new ConfigStore(configPath);
        await store1.save(config);
        const store2 = new ConfigStore(configPath);
        await store2.load();
        const band = store2.entryForBandKey(id);
        t.not(band, undefined);
        t.is(band?.style, 'dark pop');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('load rejects invalid config and leaves file unchanged', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-inv-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const invalidContent = JSON.stringify({ stationName: '', dataDir: '' }, null, '\t');
        await fs.writeFile(configPath, invalidContent);
        const store = new ConfigStore(configPath);
        await t.throwsAsync(() => store.load());
        const onDiskContent = await fs.readFile(configPath, 'utf8');
        t.is(onDiskContent, invalidContent);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('defaultConfig has one local service with an empty model and no level', (t) => {
    const config = ConfigStore.defaultConfig();
    const id = config.text.active;
    t.regex(id, /^[0-9a-f]{32}$/);
    t.deepEqual(config.text.services, [{ id, enabled: true, name: '', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: '', model: '' }]);
    t.not(ConfigStore.defaultConfig().text.active, id);
});
test('config.example.json is the default configuration with a fixed service id', async (t) => {
    const example = JSON.parse(await fs.readFile('config.example.json', 'utf8'));
    const expected = ConfigStore.defaultConfig();
    expected.text.active = example.text.active;
    expected.text.services[0].id = example.text.active;
    t.deepEqual(example, expected);
});
async function withConfigFile(content, run) {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const text = JSON.stringify(content);
        await fs.writeFile(configPath, text);
        await run(configPath, text);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
}
function libraryConfig() {
    const config = ConfigStore.defaultConfig();
    const id = testBandId('dark pop');
    config.bands = [{ id, style: 'dark pop', name: '', description: '' }];
    config.themes = [{ band: id, prompt: 'rain', enabled: true }];
    return config;
}
test('load uses a valid file as it is, without writing it', async (t) => {
    const config = libraryConfig();
    await withConfigFile({ ...config, extra: true }, async (configPath, text) => {
        const store = new ConfigStore(configPath);
        await store.load();
        t.deepEqual(store.config, config);
        t.is(await fs.readFile(configPath, 'utf8'), text);
        await t.throwsAsync(fs.stat(configPath + '.bak'));
    });
});
test('load refuses a file with one message per problem and leaves it as it is', async (t) => {
    const config = { ...libraryConfig(), bands: [null], themes: [{ band: 'x', enabled: true, audioDuration: '120' }] };
    await withConfigFile(config, async (configPath, text) => {
        await t.throwsAsync(new ConfigStore(configPath).load(), { message: `Invalid config file at ${configPath}:\nbands[0] must be an object\nthemes[0].audioDuration must be an integer between 10 and 600` });
        t.is(await fs.readFile(configPath, 'utf8'), text);
    });
});
test('transact saves the checked configuration and refuses an invalid one', async (t) => {
    const saved = [];
    const store = new ConfigStore('', async (config) => {
        saved.push(config);
    });
    const accepted = await store.transact((current) => ({ config: { ...current, stationName: 'Other', extra: true } }));
    t.deepEqual(accepted, { config: store.config });
    t.deepEqual(saved, [store.config]);
    t.false('extra' in store.config);
    const refused = await store.transact((current) => ({ config: { ...current, stationName: '' } }));
    t.deepEqual(refused, { errors: ['stationName must be a non-empty string'] });
    t.is(saved.length, 1);
    t.is(store.config.stationName, 'Other');
});
test('setNameIfEmpty names a band that has no name', async (t) => {
    const config = libraryConfig();
    const id = config.bands[0].id;
    await withConfigFile(config, async (configPath) => {
        const store = new ConfigStore(configPath);
        await store.load();
        t.true(await store.setNameIfEmpty(id, 'First'));
        t.false(await store.setNameIfEmpty(id, 'Second'));
        t.false(await store.setNameIfEmpty(testBandId('gone'), 'Third'));
        t.is(store.nameOf(id), 'First');
        const reloaded = new ConfigStore(configPath);
        await reloaded.load();
        t.is(reloaded.nameOf(id), 'First');
    });
});
test('disableTextService turns that service off and saves', async (t) => {
    const config = ConfigStore.defaultConfig();
    const other = { ...config.text.services[0], id: testBandId('other'), url: 'http://other/v1' };
    config.text.services.push(other);
    await withConfigFile(config, async (configPath) => {
        const store = new ConfigStore(configPath);
        await store.load();
        t.true(await store.disableTextService(config.text.services[0]));
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.deepEqual(onDisk.text.services, [{ ...config.text.services[0], enabled: false }, other]);
        t.deepEqual(store.config, onDisk);
    });
});
test('disableTextService leaves a changed or unknown service, without saving', async (t) => {
    const saved = [];
    const store = new ConfigStore('', async (config) => {
        saved.push(config);
    });
    const service = store.config.text.services[0];
    t.false(await store.disableTextService({ ...service, apiKey: 'other' }));
    t.false(await store.disableTextService({ ...service, id: testBandId('unknown') }));
    t.is(saved.length, 0);
    t.true(store.config.text.services[0].enabled);
});
test('save rejects when the tmp write fails and leaves memory and index unchanged', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-atomic-write-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        let failNextWrite = false;
        const store = new ConfigStore(configPath, undefined, {
            ...fs,
            writeFile: async (filePath, data) => {
                if (failNextWrite) {
                    failNextWrite = false;
                    throw new Error('injected write failure');
                }
                await fs.writeFile(filePath, data);
            }
        });
        const original = ConfigStore.defaultConfig();
        original.stationName = 'Original Station';
        original.bands = [{ id: Keys.newId(), style: 'dark pop', name: '', description: 'kept', language: 'en' }];
        await store.save(original);
        failNextWrite = true;
        const candidate = structuredClone(original);
        candidate.stationName = 'Candidate Station';
        await t.throwsAsync(() => store.save(candidate));
        t.is(store.config.stationName, 'Original Station');
        t.is(store.config.bands.length, 1);
        const band = store.entryForBandKey(original.bands[0].id);
        t.not(band, undefined);
        t.is(band?.description, 'kept');
        t.is(band?.name, '');
        const files = await fs.readdir(tmpDir);
        t.false(files.some((f) => f.startsWith('config.json.tmp-')));
        await store.save(candidate);
        t.is(store.config.stationName, 'Candidate Station');
        const store2 = new ConfigStore(configPath);
        await store2.load();
        t.is(store2.config.stationName, 'Candidate Station');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('each persistence uses a unique candidate temp name', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-atomic-tmpname-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const tmpPaths = [];
        const store = new ConfigStore(configPath, undefined, {
            ...fs,
            writeFile: async (filePath, data) => {
                tmpPaths.push(String(filePath));
                await fs.writeFile(filePath, data);
            }
        });
        const alpha = ConfigStore.defaultConfig();
        alpha.stationName = 'Alpha Station';
        const bravo = structuredClone(alpha);
        bravo.stationName = 'Bravo Station';
        await store.save(alpha);
        await store.save(bravo);
        t.is(tmpPaths.length, 2);
        t.true(tmpPaths[0].startsWith(configPath + '.tmp-'));
        t.not(tmpPaths[0], tmpPaths[1]);
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('save rejects a final rename failure after backup prep and keeps primary, memory, and index', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-atomic-rename-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        let failFinalRename = false;
        let renameCalls = 0;
        const store = new ConfigStore(configPath, undefined, {
            ...fs,
            rename: async (fromPath, toPath) => {
                renameCalls = renameCalls + 1;
                if (failFinalRename && 2 <= renameCalls) {
                    throw new Error('injected final rename failure');
                }
                await fs.rename(fromPath, toPath);
            }
        });
        const original = ConfigStore.defaultConfig();
        original.stationName = 'Original Station';
        original.bands = [{ id: Keys.newId(), style: 'dark pop', name: '', description: 'kept', language: 'en' }];
        await store.save(original);
        failFinalRename = true;
        const candidate = structuredClone(original);
        candidate.stationName = 'Candidate Station';
        await t.throwsAsync(() => store.save(candidate));
        t.is(store.config.stationName, 'Original Station');
        const band = store.entryForBandKey(original.bands[0].id);
        t.not(band, undefined);
        t.is(band?.description, 'kept');
        t.is(band?.name, '');
        const onDiskPrimary = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDiskPrimary.stationName, 'Original Station');
        const onDiskBak = JSON.parse(await fs.readFile(configPath + '.bak', 'utf8'));
        t.is(onDiskBak.stationName, 'Original Station');
        const files = await fs.readdir(tmpDir);
        t.false(files.some((f) => f.startsWith('config.json.tmp-')));
        const fresh = new ConfigStore(configPath);
        await fresh.load();
        t.is(fresh.config.stationName, 'Original Station');
        failFinalRename = false;
        await store.save(candidate);
        t.is(store.config.stationName, 'Candidate Station');
        const store2 = new ConfigStore(configPath);
        await store2.load();
        t.is(store2.config.stationName, 'Candidate Station');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('save rejects a backup failure other than ENOENT and keeps memory and index', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-atomic-bak-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const store = new ConfigStore(configPath);
        const original = ConfigStore.defaultConfig();
        original.stationName = 'Original Station';
        original.bands = [{ id: Keys.newId(), style: 'dark pop', name: '', description: 'kept', language: 'en' }];
        await store.save(original);
        await fs.mkdir(configPath + '.bak');
        const candidate = structuredClone(original);
        candidate.stationName = 'Candidate Station';
        await t.throwsAsync(() => store.save(candidate));
        t.is(store.config.stationName, 'Original Station');
        t.is(store.config.bands.length, 1);
        const band = store.entryForBandKey(original.bands[0].id);
        t.not(band, undefined);
        t.is(band?.description, 'kept');
        t.is(band?.name, '');
        await fs.rmdir(configPath + '.bak');
        await store.save(candidate);
        t.is(store.config.stationName, 'Candidate Station');
        const store2 = new ConfigStore(configPath);
        await store2.load();
        t.is(store2.config.stationName, 'Candidate Station');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('a manual name save issued while the conditional persistence is paused wins on disk, memory, and index', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-nameif5-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const id = Keys.newId();
        let releaseGate = () => { };
        const gate = new Promise((resolve) => { releaseGate = resolve; });
        let persistStarted = () => { };
        const started = new Promise((resolve) => { persistStarted = resolve; });
        let gateNextPersist = false;
        const store = new ConfigStore(configPath, async (config) => {
            if (gateNextPersist) {
                persistStarted();
                await gate;
            }
            await fs.writeFile(configPath, JSON.stringify(config, null, '\t'));
        });
        const initial = ConfigStore.defaultConfig();
        initial.bands = [{ id, style: 'dark pop', name: '', description: '', language: 'en' }];
        initial.themes = [{ band: id, prompt: 'rain', enabled: true }];
        await store.save(initial);
        gateNextPersist = true;
        const conditional = store.setNameIfEmpty(id, 'LLM Name');
        await started;
        gateNextPersist = false;
        const manual = structuredClone(store.config);
        manual.bands[0].name = 'Manual Name';
        const manualSave = store.save(manual);
        releaseGate();
        t.true(await conditional);
        await manualSave;
        t.is(store.nameOf(id), 'Manual Name');
        const band = store.entryForBandKey(id);
        t.not(band, undefined);
        t.is(band?.name, 'Manual Name');
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDisk.bands[0].name, 'Manual Name');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('two overlapping saves serialize and keep one consistent config', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-overlap-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        const store = new ConfigStore(configPath);
        const original = ConfigStore.defaultConfig();
        original.stationName = 'Original Station';
        await store.save(original);
        const alpha = structuredClone(original);
        alpha.stationName = 'Alpha Station';
        const bravo = structuredClone(original);
        bravo.stationName = 'Bravo Station';
        await Promise.all([store.save(alpha), store.save(bravo)]);
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(store.config.stationName, onDisk.stationName);
        t.true('Alpha Station' === store.config.stationName || 'Bravo Station' === store.config.stationName);
        const files = await fs.readdir(tmpDir);
        t.false(files.some((f) => f.startsWith('config.json.tmp-')));
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
test('transact merges against the config current at execution time, after a blocked save completes', async (t) => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aicast-transact-'));
    try {
        const configPath = path.join(tmpDir, 'config.json');
        let releaseGate = () => { };
        const gate = new Promise((resolve) => { releaseGate = resolve; });
        let persistStarted = () => { };
        const started = new Promise((resolve) => { persistStarted = resolve; });
        let gateNextPersist = false;
        const store = new ConfigStore(configPath, async (config) => {
            if (gateNextPersist) {
                persistStarted();
                await gate;
            }
            await fs.writeFile(configPath, JSON.stringify(config, null, '\t'));
        });
        const initial = ConfigStore.defaultConfig();
        initial.stationName = 'Initial Station';
        await store.save(initial);
        gateNextPersist = true;
        const slow = structuredClone(initial);
        slow.stationName = 'Slow Station';
        const slowSave = store.save(slow);
        await started;
        gateNextPersist = false;
        let seenStation = '';
        const patched = store.transact((current) => {
            seenStation = current.stationName;
            return { config: { ...current, stationName: 'Patched Station' } };
        });
        releaseGate();
        await slowSave;
        const outcome = await patched;
        t.true('config' in outcome);
        t.is(seenStation, 'Slow Station');
        t.is(store.config.stationName, 'Patched Station');
        const onDisk = JSON.parse(await fs.readFile(configPath, 'utf8'));
        t.is(onDisk.stationName, 'Patched Station');
    }
    finally {
        await fs.rm(tmpDir, { recursive: true });
    }
});
//# sourceMappingURL=config.test.js.map