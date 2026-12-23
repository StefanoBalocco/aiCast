import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { serveStatic } from '@hono/node-server/serve-static';
import { Keys } from './keys.js';
import { Scheduler } from './scheduler.js';
import { Settings } from './schema.js';
import { Log } from './log.js';
import { Shared } from './shared.js';
import { TextServices } from './services.js';
import { Discovery } from './discovery.js';
import { AudioCppClient } from './audiocpp.js';
export class Routes {
    static createApp(deps) {
        const app = new Hono();
        app.use('/api/*', async (c, next) => {
            await next();
            if ('GET' !== c.req.method) {
                deps.generator.kick();
                deps.broadcaster.kick();
            }
        });
        app.get('/api/config', async (c) => {
            const cfg = deps.configStore.config;
            return c.json({
                ...cfg,
                audio: Routes._withoutKey(cfg.audio),
                text: Routes._textResponse(cfg.text),
                bands: cfg.bands.map(Routes._bandResponse),
                themes: cfg.themes.map(Routes._themeResponse)
            });
        });
        app.put('/api/bands', async (c) => {
            const body = await Routes._body(c);
            if (!Array.isArray(body.bands)) {
                return c.json({ errors: ['bands must be an array'] }, 400);
            }
            const config = deps.configStore.config;
            const errors = [];
            const newIds = new Set();
            const rows = body.bands.map((row, index) => {
                let returnValue = row;
                if (Routes._isPlainObject(row)) {
                    const { bandKey, language, ...rest } = row;
                    const key = Routes._trimmed(bandKey);
                    const code = 'string' === typeof language ? language.trim().toLowerCase() : language;
                    const band = {
                        ...rest,
                        name: Routes._trimmed(row.name),
                        style: Routes._trimmed(row.style),
                        description: Routes._trimmed(row.description),
                        ...(undefined !== code && '' !== code && { language: code })
                    };
                    if ('string' === typeof key && '' !== key) {
                        const known = config.bands.some((saved) => saved.id === key);
                        if (!known) {
                            errors.push(`bands[${index}].bandKey references an unknown band id`);
                        }
                        band.id = known ? key : Keys.newId();
                    }
                    else {
                        const description = 'string' === typeof band.description ? band.description : '';
                        if ('' === description) {
                            errors.push(`bands[${index}].description must be a non-empty string`);
                        }
                        band.id = Keys.newId();
                        newIds.add(band.id);
                        band.name = '';
                        band.style = description || '-';
                        band.description = description;
                        band.language ??= Keys.defaultLanguage;
                    }
                    returnValue = band;
                }
                return returnValue;
            });
            const candidate = (current, bands) => ({
                ...current,
                bands: bands,
                themes: current.themes.filter((theme) => bands.some((band) => band?.id === theme.band))
            });
            const checked = Settings.check(candidate(config, rows));
            if ('errors' in checked) {
                errors.push(...checked.errors);
            }
            if (0 < errors.length || 'errors' in checked) {
                return c.json({ errors }, 400);
            }
            const bands = checked.config.bands;
            const fresh = bands.filter((band) => newIds.has(band.id));
            if (0 < fresh.length) {
                const llm = deps.llm();
                if (!llm) {
                    return c.json({ error: 'An enabled text service with a model is required to create a band' }, 400);
                }
                try {
                    for (const [index, band] of fresh.entries()) {
                        const language = band.language ?? Keys.defaultLanguage;
                        band.style = await deps.llmQueue.run(`bandStyle_putBands_${index}`, async () => llm.style(band.description, language));
                        band.name = await deps.llmQueue.run(`bandName_putBands_${index}`, async () => llm.bandName(band.style, language));
                    }
                }
                catch (error) {
                    Log.line('bands', 'LLM generation failed');
                    return c.json({ error: 'Band generation failed' }, 500);
                }
            }
            const outcome = await deps.configStore.transact((current) => ({ config: candidate(current, bands) }));
            return 'errors' in outcome ? c.json({ errors: outcome.errors }, 400) : c.json({ bands: outcome.config.bands.map(Routes._bandResponse) });
        });
        app.put('/api/themes', async (c) => {
            const body = await Routes._body(c);
            const themes = Array.isArray(body.themes) ? body.themes.map(Routes._themeRow) : body.themes;
            const outcome = await deps.configStore.transact((current) => ({ config: { ...current, themes: themes } }));
            if ('errors' in outcome) {
                return c.json({ errors: outcome.errors }, 400);
            }
            deps.generator.clearThemeErrors();
            return c.json({ themes: outcome.config.themes.map(Routes._themeResponse) });
        });
        app.put('/api/settings', async (c) => {
            const body = await Routes._body(c);
            if (undefined !== body.bands || undefined !== body.themes) {
                return c.json({ error: 'Settings must not contain bands or themes' }, 400);
            }
            const outcome = await deps.configStore.transact((current) => {
                const errors = [];
                const candidate = { ...current, ...body };
                candidate.listen = Routes._merged(current.listen, body.listen);
                if (null === body.streamListen) {
                    delete candidate.streamListen;
                }
                else if (undefined !== body.streamListen) {
                    candidate.streamListen = Routes._merged(current.streamListen, body.streamListen);
                }
                const audio = Routes._merged(current.audio, body.audio);
                if (Routes._isPlainObject(body.audio) && undefined === body.audio.apiKey && Routes._isPlainObject(audio)) {
                    audio.apiKey = Routes._apiKeyFor(undefined, String(audio.url), current.audio);
                }
                candidate.audio = audio;
                const generation = Routes._merged(current.generation, body.generation);
                if (Routes._isPlainObject(generation)) {
                    for (const member of ['quality', 'inferenceSteps'].filter((name) => '' === generation[name])) {
                        delete generation[member];
                    }
                }
                candidate.generation = generation;
                if (Routes._isPlainObject(body.text) && Array.isArray(body.text.services)) {
                    candidate.text = Routes._mergeText(body.text, body.text.services, current.text, errors);
                }
                return 0 < errors.length ? { errors } : { config: candidate };
            });
            if ('errors' in outcome) {
                return c.json({ errors: outcome.errors }, 400);
            }
            if (body.text) {
                Shared.applyConfig(deps.configStore);
            }
            if (body.audio) {
                deps.generator.clearAudioError();
            }
            return c.json({
                stationName: outcome.config.stationName,
                listen: outcome.config.listen,
                streamListen: outcome.config.streamListen,
                audio: Routes._withoutKey(outcome.config.audio),
                text: Routes._textResponse(outcome.config.text),
                generation: outcome.config.generation
            });
        });
        app.post('/api/text/models', async (c) => {
            let returnValue;
            const request = await Routes._textRequest(c, deps.configStore.config.text);
            if ('error' in request) {
                returnValue = c.json(request, 400);
            }
            else {
                const result = await Discovery.models(deps.fetchImpl, request.target, deps.discoveryTimeoutMs ?? 8000, c.req.raw.signal);
                returnValue = Routes._modelsReply(c, result);
            }
            return returnValue;
        });
        app.post('/api/audio/models', async (c) => {
            let returnValue;
            const body = await Routes._body(c);
            const base = Discovery.base(body.url);
            if (!base) {
                returnValue = c.json({ error: 'Invalid audio endpoint URL' }, 400);
            }
            else {
                const target = { type: 'openai', base: base, apiKey: Routes._apiKeyFor(body.apiKey, base, deps.configStore.config.audio).trim() };
                const result = await Discovery.list(deps.fetchImpl, target, AudioCppClient.modelsPath, AudioCppClient.offered, deps.discoveryTimeoutMs ?? 8000, c.req.raw.signal);
                returnValue = Routes._modelsReply(c, result);
            }
            return returnValue;
        });
        app.post('/api/text/levels', async (c) => {
            let returnValue;
            const request = await Routes._textRequest(c, deps.configStore.config.text);
            if ('error' in request) {
                returnValue = c.json(request, 400);
            }
            else {
                const model = 'string' === typeof request.body.model ? request.body.model.trim() : '';
                if ('' === model) {
                    returnValue = c.json({ error: 'Invalid levels request' }, 400);
                }
                else {
                    const levels = await Discovery.levels(deps.fetchImpl, request.target, model, deps.discoveryTimeoutMs ?? 8000, c.req.raw.signal);
                    returnValue = c.json(levels);
                }
            }
            return returnValue;
        });
        app.post('/api/reset', async (c) => {
            const body = await Routes._body(c);
            const count = Object.keys(body).length;
            const { band, theme } = body;
            if (0 === count) {
                await deps.stateStore.reset();
            }
            else if ('string' === typeof band && (1 === count || (2 === count && 'string' === typeof theme))) {
                if (!deps.configStore.entryForBandKey(band)) {
                    return c.json({ error: 'Unknown bandKey' }, 400);
                }
                if ('string' === typeof theme) {
                    await deps.stateStore.resetSlot(band, Keys.themeKey(theme));
                }
                else {
                    await deps.stateStore.reset(band);
                }
            }
            else {
                return c.json({ error: 'Invalid reset request' }, 400);
            }
            return new Response(null, { status: 204 });
        });
        app.post('/api/totalplays/reset', async () => {
            await deps.stateStore.resetTotalPlays();
            return new Response(null, { status: 204 });
        });
        app.post('/api/next', async (c) => {
            const body = await Routes._body(c);
            const count = Object.keys(body).length;
            const { band, theme } = body;
            if (0 === count) {
                await deps.stateStore.clearNext();
            }
            else if (2 === count && 'string' === typeof band && 'string' === typeof theme) {
                const themeKey = Keys.themeKey(theme);
                const matching = Scheduler.activeSlots(deps.configStore.config).find(Routes._isSlot(band, themeKey));
                if (!matching || !deps.configStore.entryForBandKey(band)) {
                    return c.json({ error: 'Unknown or disabled band/theme pair' }, 400);
                }
                await deps.stateStore.setNext(band, themeKey);
            }
            else {
                return c.json({ error: 'Invalid next request' }, 400);
            }
            return new Response(null, { status: 204 });
        });
        app.get('/api/status', async (c) => {
            const readyCount = await deps.generator.readyCount();
            const config = deps.configStore.config;
            const current = deps.broadcaster.current;
            const activeSlots = Scheduler.activeSlots(config);
            const override = deps.stateStore.getNext();
            let nextSlot;
            if (override) {
                nextSlot = activeSlots.find(Routes._isSlot(override.bandKey, override.themeKey));
            }
            if (!nextSlot && 0 < activeSlots.length) {
                const currentIndex = current ? activeSlots.findIndex(Routes._isSlot(current.bandKey, current.themeKey)) : -1;
                const index = -1 === currentIndex ? Scheduler.startAfterCursor(config, activeSlots, deps.stateStore.getCursor()) : currentIndex + 1;
                nextSlot = activeSlots[index % activeSlots.length];
            }
            const counts = config.bands.map((band) => ({
                bandKey: band.id,
                style: band.style,
                name: band.name,
                language: band.language,
                slots: config.themes.filter((theme) => theme.band === band.id).map((theme) => {
                    const themeKey = Keys.themeKey(theme.prompt);
                    const next = !!nextSlot && Routes._isSlot(band.id, themeKey)(nextSlot);
                    return {
                        name: theme.prompt?.trim() ? theme.prompt : '[instrumental]',
                        plays: deps.stateStore.slotPlays(band.id, themeKey),
                        enabled: theme.enabled,
                        live: !!current && current.bandKey === band.id && current.themeKey === themeKey,
                        next: next,
                        nextForced: next && !!override && override.bandKey === band.id && override.themeKey === themeKey
                    };
                })
            }));
            return c.json({
                onAir: deps.broadcaster.onAir,
                listeners: deps.broadcaster.listeners,
                current: deps.broadcaster.current,
                readyCount,
                generating: deps.generator.generating,
                audioError: deps.generator.audioError,
                themeErrors: deps.generator.themeErrors,
                totalPlays: deps.stateStore.totalPlays,
                textApi: deps.llm()?.resolvedApi,
                textService: Shared.instance.textService,
                textErrors: Shared.instance.textErrors,
                counts
            });
        });
        if (false !== deps.includeStream) {
            Routes._registerStream(app, deps);
        }
        app.get('/', serveStatic({
            root: deps.wwwDir,
            rewriteRequestPath: (_requestPath) => '/index.html'
        }));
        app.use('*', serveStatic({
            root: deps.wwwDir
        }));
        Routes._installErrorHandler(app);
        return app;
    }
    static _installErrorHandler(app) {
        app.onError((error, c) => {
            if (error instanceof HTTPException) {
                return error.getResponse();
            }
            Log.line('routes', 'unhandled request failure');
            return c.json({ error: 'Internal server error' }, 500);
        });
    }
    static _modelsReply(c, result) {
        let returnValue;
        if ('ok' === result.outcome) {
            returnValue = c.json({ models: result.models });
        }
        else if ('timeout' === result.outcome) {
            returnValue = c.json({ error: 'Model discovery timed out' }, 504);
        }
        else {
            returnValue = c.json({ error: 'Model discovery failed' }, 502);
        }
        return returnValue;
    }
    static _isPlainObject(value) {
        return 'object' === typeof value && !!value && !Array.isArray(value);
    }
    static async _body(c) {
        let body;
        try {
            body = await c.req.json();
        }
        catch (error) {
        }
        if (!Routes._isPlainObject(body)) {
            throw new HTTPException(400, { res: c.json({ error: 'Invalid request: expected a JSON object' }, 400) });
        }
        return body;
    }
    static _trimmed(value) {
        return 'string' === typeof value ? value.trim() : value;
    }
    static _merged(saved, submitted) {
        let returnValue = saved;
        if (Routes._isPlainObject(submitted)) {
            returnValue = { ...saved, ...submitted };
        }
        else if (undefined !== submitted) {
            returnValue = submitted;
        }
        return returnValue;
    }
    static _themeRow(row) {
        let returnValue = row;
        if (Routes._isPlainObject(row)) {
            const { band, prompt, audioDuration, ...rest } = row;
            const text = Routes._trimmed(prompt);
            returnValue = {
                ...rest,
                band: Routes._trimmed(band),
                ...(undefined !== text && '' !== text && { prompt: text }),
                ...(![undefined, '', 0].includes(audioDuration) && { audioDuration })
            };
        }
        return returnValue;
    }
    static _bandResponse(band) {
        const { id, ...members } = band;
        return { bandKey: id, ...members };
    }
    static _themeResponse(theme) {
        return { ...theme, themeKey: Keys.themeKey(theme.prompt) };
    }
    static _isSlot(bandKey, themeKey) {
        return (slot) => slot.bandKey === bandKey && slot.themeKey === themeKey;
    }
    static async _textRequest(c, text) {
        let returnValue;
        const body = await Routes._body(c);
        const type = TextServices.types.find((known) => known === body.type);
        if (!type) {
            returnValue = { error: 'Invalid text service type' };
        }
        else {
            const base = Discovery.base(body.url);
            if (!base) {
                returnValue = { error: 'Invalid text endpoint URL' };
            }
            else {
                const saved = text.services.find((service) => service.id === body.id);
                returnValue = { body: body, target: { type: type, base: base, apiKey: Routes._apiKeyFor(body.apiKey, base, Routes._savedEndpoint(saved)).trim() } };
            }
        }
        return returnValue;
    }
    static _textResponse(text) {
        return { active: text.active, services: text.services.map((service) => Routes._withoutKey(service)) };
    }
    static _savedEndpoint(service) {
        return service ? { url: TextServices.baseUrl(service), apiKey: service.apiKey } : { url: '', apiKey: '' };
    }
    static _mergeText(text, rows, current, errors) {
        const services = rows.map((row, index) => {
            let returnValue = row;
            if (Routes._isPlainObject(row)) {
                const isNew = undefined === row.id || '' === row.id;
                const saved = current.services.find((service) => service.id === row.id);
                if (!isNew && !saved && 'string' === typeof row.id) {
                    errors.push(`text.services[${index}].id references an unknown service`);
                }
                const { reasoningEffort, sessionHeader, ...rest } = row;
                const url = TextServices.baseUrl({ url: 'string' === typeof row.url ? row.url : '' });
                const level = Routes._trimmed(reasoningEffort);
                const temperature = undefined !== row.temperature ? row.temperature : saved?.temperature;
                returnValue = {
                    ...rest,
                    id: isNew ? Keys.newId() : row.id,
                    name: Routes._trimmed(row.name),
                    url: Routes._trimmed(row.url),
                    model: Routes._trimmed(row.model),
                    apiKey: undefined !== row.apiKey ? row.apiKey : Routes._apiKeyFor(undefined, url, Routes._savedEndpoint(saved)),
                    ...(undefined !== level && '' !== level && { reasoningEffort: level }),
                    ...(undefined !== temperature && { temperature }),
                    ...(undefined !== sessionHeader && false !== sessionHeader && { sessionHeader })
                };
            }
            return returnValue;
        });
        let active = text.active;
        if ('number' === typeof active) {
            const chosen = services[active];
            active = Routes._isPlainObject(chosen) ? chosen.id : active;
        }
        const inUse = services.find((service) => Routes._isPlainObject(service) && service.id === active);
        if (Routes._isPlainObject(inUse) && '' === inUse.model) {
            errors.push('The text service in use must have a model');
        }
        return { active: active, services: services };
    }
    static _withoutKey(endpoint) {
        const { apiKey, ...returnValue } = endpoint;
        return { ...returnValue, apiKeySet: '' !== apiKey };
    }
    static _apiKeyFor(submitted, url, saved) {
        let returnValue = '';
        if ('string' === typeof submitted) {
            returnValue = submitted;
        }
        else if (url === saved.url || (URL.canParse(url) && URL.canParse(saved.url) && new URL(url).origin === new URL(saved.url).origin)) {
            returnValue = saved.apiKey;
        }
        return returnValue;
    }
    static _registerStream(app, deps) {
        app.get('/stream', async (c) => {
            const wantsIcy = c.req.header('icy-metadata');
            const wantsIcyMeta = '1' === wantsIcy;
            const stationName = deps.configStore.config.stationName;
            let unsubscribe;
            let active = true;
            const stop = (controller) => {
                if (active) {
                    active = false;
                    if (unsubscribe) {
                        unsubscribe();
                    }
                    if (controller) {
                        try {
                            controller.close();
                        }
                        catch (error) {
                        }
                    }
                }
            };
            return c.newResponse(new ReadableStream({
                start(controller) {
                    unsubscribe = deps.broadcaster.addListener((chunk) => {
                        if (active) {
                            try {
                                controller.enqueue(new Uint8Array(chunk));
                            }
                            catch (error) {
                                stop(undefined);
                            }
                        }
                    }, wantsIcyMeta);
                    if (c.req.raw.signal) {
                        c.req.raw.signal.addEventListener('abort', () => {
                            stop(controller);
                        });
                    }
                },
                cancel() {
                    stop(undefined);
                }
            }), {
                headers: {
                    'Content-Type': 'audio/mpeg',
                    'Cache-Control': 'no-store',
                    'icy-name': stationName,
                    ...(wantsIcyMeta && { 'icy-metaint': '16000' })
                }
            });
        });
    }
    static createStreamApp(deps) {
        const app = new Hono();
        Routes._registerStream(app, deps);
        Routes._installErrorHandler(app);
        return app;
    }
}
//# sourceMappingURL=routes.js.map