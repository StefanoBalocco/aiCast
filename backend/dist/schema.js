import { z } from 'zod';
import { Keys } from './keys.js';
import { TextServices } from './services.js';
export class Settings {
    static _audioApis = ['acestep', 'acestep.cpp', 'audio.cpp'];
    static _text = Settings._field(Settings._isText, 'must be a non-empty string');
    static _string = Settings._field((value) => 'string' === typeof value, 'must be a string');
    static _boolean = Settings._field((value) => 'boolean' === typeof value, 'must be a boolean');
    static _id = Settings._field((value) => 'string' === typeof value && /^[0-9a-f]{32}$/.test(value), 'must be 32 lowercase hex characters');
    static _listen = z.object({
        host: Settings._text,
        port: Settings._integer(1, 65535, 'must be an integer between 1 and 65535')
    }, { error: 'must be an object' });
    static _bands = z.array(z.object({
        id: Settings._id,
        name: Settings._string,
        style: Settings._text,
        description: Settings._string,
        language: Settings._field((value) => 'string' === typeof value && /^[a-z]{2}$/i.test(value), 'must be exactly 2 ISO 639-1 letters').optional()
    }, { error: 'must be an object' }), { error: 'must be an array' }).superRefine((bands, context) => {
        Settings._duplicates(context, bands.map((band) => band.id), [], 'bands', 'band id');
    });
    static _themes = z.array(z.object({
        band: Settings._field((value) => 'string' === typeof value, 'references an unknown bandKey'),
        prompt: Settings._field((value) => 'string' === typeof value, 'must be a string or omitted').optional(),
        enabled: Settings._boolean,
        audioDuration: Settings._integer(10, 600, 'must be an integer between 10 and 600').optional()
    }, { error: 'must be an object' }), { error: 'must be an array' }).superRefine((themes, context) => {
        const identities = themes.map((theme) => 'string' === typeof theme.band && (undefined === theme.prompt || 'string' === typeof theme.prompt) ? JSON.stringify([theme.band, Keys.themeKey(theme.prompt)]) : undefined);
        Settings._duplicates(context, identities, [], 'themes', 'band and themeKey');
    });
    static _service = z.object({
        id: Settings._id,
        enabled: Settings._boolean,
        name: Settings._string,
        type: Settings._field((value) => TextServices.types.includes(value), `must be one of: ${TextServices.types.join(', ')}`),
        url: Settings._text,
        apiKey: Settings._string,
        model: Settings._string,
        reasoningEffort: Settings._field((value) => 'string' === typeof value && TextServices.levelPattern.test(value), 'must be 1 to 32 letters, digits, hyphens or underscores').optional(),
        temperature: Settings._field((value) => 'number' === typeof value && 0.75 <= value && 2 >= value, 'must be a number between 0.75 and 2').optional(),
        sessionHeader: Settings._boolean.optional()
    }, { error: 'must be an object' }).superRefine((service, context) => {
        const level = service.reasoningEffort;
        if ('anthropic' === service.type && 'string' === typeof level && TextServices.levelPattern.test(level) && !TextServices.standardLevels.includes(level)) {
            context.addIssue({ code: 'custom', path: ['reasoningEffort'], message: `must be one of: ${TextServices.standardLevels.join(', ')}` });
        }
    });
    static _textSection = z.object({
        active: Settings._field((value) => 'string' === typeof value, 'must be the id of a service'),
        services: z.array(Settings._service, { error: 'must be an array' })
    }, { error: 'must be an object' }).superRefine((text, context) => {
        const ids = text.services.map((service) => service.id);
        const addresses = text.services.map((service) => {
            const base = 'string' === typeof service.url ? TextServices.baseUrl(service) : '';
            return '' === base ? undefined : JSON.stringify([service.type, URL.canParse(base) ? new URL(base).href : base]);
        });
        Settings._duplicates(context, ids, ['services'], 'text.services', 'id');
        Settings._duplicates(context, addresses, ['services'], 'text.services', 'type and address');
        if ('string' === typeof text.active && (0 === ids.length ? '' !== text.active : !ids.includes(text.active))) {
            context.addIssue({ code: 'custom', path: ['active'], message: 'must be the id of a service' });
        }
    });
    static _schema = z.object({
        stationName: Settings._text,
        listen: Settings._listen,
        streamListen: Settings._listen.optional(),
        dataDir: Settings._text,
        bands: Settings._bands,
        themes: Settings._themes,
        audio: z.object({
            url: Settings._text,
            apiKey: Settings._string,
            api: Settings._field((value) => Settings._audioApis.includes(value), `must be one of: ${Settings._audioApis.join(', ')}`),
            model: Settings._field((value) => 'string' === typeof value, 'must be a non-empty string')
        }, { error: 'must be an object' }).superRefine((audio, context) => {
            if ('audio.cpp' === audio.api && 'string' === typeof audio.model && '' === audio.model.trim()) {
                context.addIssue({ code: 'custom', path: ['model'], message: 'must be a non-empty string' });
            }
        }),
        text: Settings._textSection,
        generation: z.object({
            audioDuration: Settings._integer(10, 600, 'must be an integer between 10 and 600'),
            inferenceSteps: Settings._integer(1, 200, 'must be an integer between 1 and 200').optional(),
            quality: Settings._integer(0, 8, 'must be an integer between 0 and 8').optional(),
            lookahead: Settings._integer(1, Infinity, 'must be an integer >= 1'),
            disableRejectedThemes: Settings._boolean.optional()
        }, { error: 'must be an object' })
    }, { error: 'Config must be an object' }).superRefine((settings, context) => {
        const stream = settings.streamListen;
        if (stream && stream.host === settings.listen.host && stream.port === settings.listen.port) {
            context.addIssue({ code: 'custom', path: ['streamListen'], message: 'must differ from listen (same host and port)' });
        }
        const ids = new Set(settings.bands.map((band) => band.id));
        settings.themes.forEach((theme, index) => {
            if ('string' === typeof theme.band && !ids.has(theme.band)) {
                context.addIssue({ code: 'custom', path: ['themes', index, 'band'], message: 'references an unknown bandKey' });
            }
        });
    });
    static check(raw) {
        const result = Settings._schema.safeParse(raw);
        return result.success ? { config: result.data } : { errors: result.error.issues.map((issue) => 0 === issue.path.length ? issue.message : `${Settings._path(issue.path)} ${issue.message}`) };
    }
    static _duplicates(context, identities, path, name, what) {
        identities.forEach((identity, index) => {
            const first = identities.indexOf(identity);
            if (undefined !== identity && first < index) {
                context.addIssue({ code: 'custom', path: [...path, index], message: `duplicates ${name}[${first}]: same ${what}` });
            }
        });
    }
    static _isText(value) {
        return 'string' === typeof value && 0 !== value.trim().length;
    }
    static _field(check, message) {
        return z.custom(check, { error: message, abort: false });
    }
    static _integer(min, max, message) {
        return Settings._field((value) => Number.isInteger(value) && min <= value && max >= value, message);
    }
    static _path(path) {
        return path.reduce((text, key) => {
            let returnValue;
            if ('number' === typeof key) {
                returnValue = `${text}[${key}]`;
            }
            else {
                returnValue = '' === text ? String(key) : `${text}.${String(key)}`;
            }
            return returnValue;
        }, '');
    }
}
//# sourceMappingURL=schema.js.map