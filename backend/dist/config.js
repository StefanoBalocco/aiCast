import { promises as fs } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { Keys } from './keys.js';
import { Settings } from './schema.js';
export class ConfigStore {
    _path;
    _config;
    _persistImpl;
    _mutationTail;
    _fsOps;
    _tmpSeq;
    constructor(path, persist, fsOps) {
        this._path = path;
        this._config = ConfigStore.defaultConfig();
        this._persistImpl = persist;
        this._mutationTail = Promise.resolve();
        this._fsOps = fsOps ?? fs;
        this._tmpSeq = 0;
    }
    static defaultConfig() {
        const service = { id: Keys.newId(), enabled: true, name: '', type: 'openai', url: 'http://localhost:8080/api/v1', apiKey: '', model: '' };
        return {
            stationName: 'aiCast',
            listen: { host: '127.0.0.1', port: 8008 },
            dataDir: './data',
            bands: [],
            themes: [],
            audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep', model: '' },
            text: { active: service.id, services: [service] },
            generation: {
                audioDuration: 180,
                quality: 2,
                lookahead: 3,
                disableRejectedThemes: false
            }
        };
    }
    get config() {
        return this._config;
    }
    async load() {
        let fileContent;
        try {
            fileContent = await fs.readFile(this._path, 'utf8');
        }
        catch (error) {
            const readError = error;
            if ('ENOENT' !== readError.code) {
                throw new Error(`Cannot read config file at ${this._path}: ${readError.message}`);
            }
        }
        if (undefined === fileContent) {
            await this.save(ConfigStore.defaultConfig());
        }
        else {
            let loaded;
            try {
                loaded = JSON.parse(fileContent);
            }
            catch (error) {
                throw new Error(`Invalid JSON in config file at ${this._path}: ${error.message}`);
            }
            const checked = Settings.check(loaded);
            if ('errors' in checked) {
                throw new Error(`Invalid config file at ${this._path}:\n${checked.errors.join('\n')}`);
            }
            this._config = checked.config;
        }
    }
    async save(config) {
        await this._enqueueMutation(async () => {
            await this._persist(config);
            this._config = config;
        });
    }
    async transact(patch) {
        return this._enqueueMutation(async () => {
            const outcome = patch(structuredClone(this._config));
            const returnValue = 'config' in outcome ? Settings.check(outcome.config) : outcome;
            if ('config' in returnValue) {
                await this._persist(returnValue.config);
                this._config = returnValue.config;
            }
            return returnValue;
        });
    }
    async disableTextService(failed) {
        const outcome = await this.transact((current) => {
            const service = current.text.services.find((entry) => isDeepStrictEqual(entry, failed));
            if (!service) {
                return { errors: [] };
            }
            service.enabled = false;
            return { config: current };
        });
        return 'config' in outcome;
    }
    async disableTheme(bandId, themeKey) {
        const outcome = await this.transact((current) => {
            const theme = current.themes.find((entry) => entry.band === bandId && Keys.themeKey(entry.prompt) === themeKey);
            if (!theme) {
                return { errors: [] };
            }
            theme.enabled = false;
            return { config: current };
        });
        return 'config' in outcome;
    }
    async _persist(config) {
        if (!this._persistImpl) {
            const tmpPath = this._candidateTmpPath();
            try {
                await this._fsOps.writeFile(tmpPath, JSON.stringify(config, null, '\t'));
                try {
                    await this._fsOps.copyFile(this._path, this._path + '.bak');
                }
                catch (error) {
                    const err = error;
                    if ('ENOENT' !== err.code) {
                        throw error;
                    }
                }
                await this._fsOps.rename(tmpPath, this._path);
            }
            catch (error) {
                try {
                    await this._fsOps.rm(tmpPath, { force: true });
                }
                catch (cleanupError) {
                }
                throw error;
            }
        }
        else {
            await this._persistImpl(config);
        }
    }
    _candidateTmpPath() {
        const seq = this._tmpSeq;
        this._tmpSeq = this._tmpSeq + 1;
        return `${this._path}.tmp-${process.pid}-${seq}`;
    }
    _enqueueMutation(task) {
        const next = this._mutationTail.then(task, task);
        this._mutationTail = next.then(() => { }, () => { });
        return next;
    }
    entryForBandKey(bandId) {
        return this._config.bands.find((band) => band.id === bandId);
    }
    nameOf(bandId) {
        return this.entryForBandKey(bandId)?.name;
    }
    async setNameIfEmpty(bandId, name) {
        const outcome = await this.transact((current) => {
            const band = current.bands.find((entry) => entry.id === bandId && '' === entry.name);
            if (!band) {
                return { errors: [] };
            }
            band.name = name;
            return { config: current };
        });
        return 'config' in outcome;
    }
}
//# sourceMappingURL=config.js.map