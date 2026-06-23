import { promises as fs } from 'node:fs';
import { Keys } from './keys.js';
export class ConfigStore {
    _path;
    _config;
    _bandIndex;
    constructor(path) {
        this._path = path;
        this._config = ConfigStore.defaultConfig();
        this._bandIndex = new Map();
        this._reindex();
    }
    static defaultConfig() {
        return {
            stationName: 'aiCast',
            listen: { host: '127.0.0.1', port: 8008 },
            dataDir: './data',
            bands: [],
            themes: [],
            audio: { url: 'http://localhost:8001', apiKey: '', api: 'acestep' },
            text: { url: 'http://localhost:8080/api/v1', apiKey: '', model: '', reasoningEffort: 'high' },
            generation: {
                audioDuration: 180,
                inferenceSteps: 8,
                quality: 2,
                lookahead: 1
            }
        };
    }
    static validate(raw) {
        const errors = [];
        if ('object' === typeof raw && null !== raw) {
            const config = raw;
            if ('string' !== typeof config.stationName || 0 === config.stationName.trim().length) {
                errors.push('stationName must be a non-empty string');
            }
            if ('string' !== typeof config.dataDir || 0 === config.dataDir.trim().length) {
                errors.push('dataDir must be a non-empty string');
            }
            if ('object' !== typeof config.listen || null === config.listen) {
                errors.push('listen must be an object');
            }
            else {
                const listen = config.listen;
                if ('string' !== typeof listen.host || 0 === listen.host.trim().length) {
                    errors.push('listen.host must be a non-empty string');
                }
                if ('number' !== typeof listen.port || !Number.isInteger(listen.port) || listen.port < 1 || listen.port > 65535) {
                    errors.push('listen.port must be an integer between 1 and 65535');
                }
            }
            if (undefined !== config.streamListen) {
                if ('object' !== typeof config.streamListen || null === config.streamListen) {
                    errors.push('streamListen must be an object');
                }
                else {
                    const streamListen = config.streamListen;
                    if ('string' !== typeof streamListen.host || 0 === streamListen.host.trim().length) {
                        errors.push('streamListen.host must be a non-empty string');
                    }
                    if ('number' !== typeof streamListen.port || !Number.isInteger(streamListen.port) || streamListen.port < 1 || streamListen.port > 65535) {
                        errors.push('streamListen.port must be an integer between 1 and 65535');
                    }
                    if ('object' === typeof config.listen && null !== config.listen) {
                        const listen = config.listen;
                        if (streamListen.host === listen.host && streamListen.port === listen.port) {
                            errors.push('streamListen must differ from listen (same host and port)');
                        }
                    }
                }
            }
            if (!Array.isArray(config.bands)) {
                errors.push('bands must be an array');
            }
            else {
                const seenBandKeys = new Set();
                const bands = config.bands;
                for (let iL1 = 0; iL1 < bands.length; iL1++) {
                    const band = bands[iL1];
                    if ('string' === typeof band.prompt && 0 !== band.prompt.trim().length) {
                        if ('string' !== typeof band.bandName) {
                            errors.push(`bands[${iL1}].bandName must be a string`);
                        }
                        if ('string' !== typeof band.comment) {
                            errors.push(`bands[${iL1}].comment must be a string`);
                        }
                        const language = band.language;
                        if (language && !/^[a-z]{2}$/i.test(language)) {
                            errors.push(`bands[${iL1}].language must be exactly 2 ISO 639-1 letters`);
                        }
                        const bKey = Keys.bandKey(band.prompt, language);
                        if (seenBandKeys.has(bKey)) {
                            errors.push(`duplicate bandKey for prompt "${band.prompt}", language "${language ?? Keys.defaultLanguage}"`);
                        }
                        seenBandKeys.add(bKey);
                    }
                    else {
                        errors.push(`bands[${iL1}].prompt must be a non-empty string`);
                    }
                }
            }
            if (!Array.isArray(config.themes)) {
                errors.push('themes must be an array');
            }
            else {
                const themes = config.themes;
                for (let iL1 = 0; iL1 < themes.length; iL1++) {
                    const theme = themes[iL1];
                    if ('string' !== typeof theme.band) {
                        errors.push(`themes[${iL1}].band must be a string`);
                    }
                    if (theme.prompt !== undefined && 'string' !== typeof theme.prompt) {
                        errors.push(`themes[${iL1}].prompt must be a string or omitted`);
                    }
                    if ('boolean' !== typeof theme.enabled) {
                        errors.push(`themes[${iL1}].enabled must be a boolean`);
                    }
                    if (undefined !== theme.audioDuration) {
                        if ('number' !== typeof theme.audioDuration || !Number.isInteger(theme.audioDuration) || theme.audioDuration < 10 || theme.audioDuration > 600) {
                            errors.push(`themes[${iL1}].audioDuration must be an integer between 10 and 600`);
                        }
                    }
                }
            }
            if ('object' !== typeof config.audio || null === config.audio) {
                errors.push('audio must be an object');
            }
            else {
                const audio = config.audio;
                if ('string' !== typeof audio.url || 0 === audio.url.trim().length) {
                    errors.push('audio.url must be a non-empty string');
                }
                if ('string' !== typeof audio.apiKey) {
                    errors.push('audio.apiKey must be a string');
                }
                const validApis = ['acestep', 'acestep.cpp'];
                if (!validApis.includes(audio.api)) {
                    errors.push(`audio.api must be one of: ${validApis.join(', ')}`);
                }
            }
            if ('object' !== typeof config.text || null === config.text) {
                errors.push('text must be an object');
            }
            else {
                const text = config.text;
                if ('string' !== typeof text.url || 0 === text.url.trim().length) {
                    errors.push('text.url must be a non-empty string');
                }
                if ('string' !== typeof text.apiKey) {
                    errors.push('text.apiKey must be a string');
                }
                if ('string' !== typeof text.model) {
                    errors.push('text.model must be a string');
                }
                if (undefined !== text.temperature) {
                    if ('number' !== typeof text.temperature || !Number.isFinite(text.temperature)) {
                        errors.push('text.temperature must be a finite number');
                    }
                    else {
                        const temp = text.temperature;
                        if (temp < 0.75 || temp > 2) {
                            errors.push('text.temperature must be between 0.75 and 2');
                        }
                    }
                }
                if (undefined !== text.reasoningEffort && 'string' !== typeof text.reasoningEffort) {
                    errors.push('text.reasoningEffort must be a string');
                }
            }
            if ('object' !== typeof config.generation || null === config.generation) {
                errors.push('generation must be an object');
            }
            else {
                const gen = config.generation;
                if ('number' !== typeof gen.audioDuration || !Number.isInteger(gen.audioDuration) || gen.audioDuration < 10 || gen.audioDuration > 600) {
                    errors.push('duration must be an integer between 10 and 600');
                }
                if ('number' !== typeof gen.inferenceSteps || !Number.isInteger(gen.inferenceSteps) || gen.inferenceSteps < 1 || gen.inferenceSteps > 200) {
                    errors.push('generation.inferenceSteps must be an integer between 1 and 200');
                }
                if (undefined !== gen.quality) {
                    if ('number' !== typeof gen.quality || !Number.isInteger(gen.quality) || gen.quality < 0 || gen.quality > 8) {
                        errors.push('generation.quality must be an integer between 0 and 8');
                    }
                }
                if ('number' !== typeof gen.lookahead || !Number.isInteger(gen.lookahead) || gen.lookahead < 1) {
                    errors.push('generation.lookahead must be an integer >= 1');
                }
            }
        }
        else {
            errors.push('Config must be an object');
        }
        return errors;
    }
    get config() {
        return this._config;
    }
    async load() {
        let fileContent;
        let readError;
        try {
            fileContent = await fs.readFile(this._path, 'utf8');
        }
        catch (error) {
            readError = error;
        }
        if (undefined !== fileContent) {
            let loaded;
            let parseError;
            try {
                loaded = JSON.parse(fileContent);
            }
            catch (error) {
                parseError = error instanceof Error ? error : new Error(String(error));
            }
            if (undefined === parseError) {
                const errors = ConfigStore.validate(loaded);
                if (0 === errors.length) {
                    this._config = loaded;
                    this._reindex();
                }
                else {
                    throw new Error(`Invalid config file at ${this._path}:\n${errors.join('\n')}`);
                }
            }
            else {
                throw new Error(`Invalid JSON in config file at ${this._path}: ${parseError.message}`);
            }
        }
        else if (undefined !== readError && 'ENOENT' === readError.code) {
            this._config = ConfigStore.defaultConfig();
            await this.save(this._config);
            this._reindex();
        }
        else {
            const message = undefined !== readError ? readError.message : 'unknown error';
            throw new Error(`Cannot read config file at ${this._path}: ${message}`);
        }
    }
    async save(config) {
        this._config = config;
        const tmpPath = this._path + '.tmp';
        await fs.writeFile(tmpPath, JSON.stringify(config, null, '\t'));
        try {
            await fs.rename(this._path, this._path + '.bak');
        }
        catch (error) {
        }
        await fs.rename(tmpPath, this._path);
        this._reindex();
    }
    _reindex() {
        this._bandIndex = new Map();
        let cL1 = this._config.bands.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const band = this._config.bands[iL1];
            const bKey = Keys.bandKey(band.prompt, band.language);
            this._bandIndex.set(bKey, band);
        }
    }
    entryForBandKey(bKey) {
        let returnValue;
        const band = this._bandIndex.get(bKey);
        if (band !== undefined) {
            returnValue = band;
        }
        return returnValue;
    }
    bandNameOf(bKey) {
        let returnValue;
        const band = this._bandIndex.get(bKey);
        if (band !== undefined) {
            returnValue = band.bandName;
        }
        return returnValue;
    }
    async setBandName(band, name) {
        const bKey = Keys.bandKey(band.prompt, band.language);
        const real = this._bandIndex.get(bKey);
        if (real !== undefined) {
            real.bandName = name;
            await this.save(this._config);
        }
    }
}
//# sourceMappingURL=config.js.map