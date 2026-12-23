import { Log } from './log.js';
import { TextServices } from './services.js';
export class Discovery {
    static base(url) {
        let returnValue;
        if ('string' === typeof url && URL.canParse(url.trim())) {
            const parsed = new URL(url.trim());
            if (('http:' === parsed.protocol || 'https:' === parsed.protocol) && '' === parsed.username && '' === parsed.password && '' === parsed.search && '' === parsed.hash) {
                returnValue = parsed.origin + parsed.pathname.replace(/\/+$/, '') + '/';
            }
        }
        return returnValue;
    }
    static levelsOf(row) {
        let returnValue = {};
        const openCode = Discovery._record(row.capabilities)?.reasoning;
        const openCodeFields = Discovery._record(openCode);
        const openRouter = Discovery._record(row.reasoning);
        const effort = Discovery._record(Discovery._record(row.capabilities)?.effort);
        const thinking = Discovery._record(Discovery._record(row.capabilities)?.thinking);
        if (openCodeFields) {
            const efforts = Array.isArray(openCodeFields.effort) ? openCodeFields.effort : [];
            const listed = true === openCodeFields.toggle ? ['none', ...efforts] : efforts;
            returnValue = false === openCodeFields.supported ? { levels: [] } : Discovery._reading(listed, Discovery._record(openCodeFields.default)?.value);
        }
        else if (openRouter) {
            let efforts = openRouter.supported_efforts;
            if (undefined === efforts) {
                efforts = ['none'];
            }
            else if (null === efforts) {
                efforts = TextServices.standardLevels;
            }
            if (Array.isArray(efforts)) {
                returnValue = Discovery._reading(efforts, openRouter.default_effort, true === openRouter.mandatory ? 'none' : undefined);
            }
        }
        else if (false === thinking?.supported) {
            returnValue = { levels: [] };
        }
        else if (true === effort?.supported) {
            const disabled = Discovery._record(Discovery._record(thinking?.types)?.disabled)?.supported;
            const supported = TextServices.standardLevels.filter((name) => true === Discovery._record(effort[name])?.supported);
            returnValue = Discovery._reading(true === disabled ? ['none', ...supported] : supported, undefined);
        }
        else if (Array.isArray(row.supported_parameters) && !row.supported_parameters.includes('reasoning')) {
            returnValue = { levels: [] };
        }
        return returnValue;
    }
    static async models(fetchImpl, target, timeoutMs, signal) {
        const path = 'anthropic' === target.type ? 'models?limit=1000' : 'models';
        return Discovery.list(fetchImpl, target, path, Discovery._textModels, timeoutMs, signal);
    }
    static async list(fetchImpl, target, path, read, timeoutMs, signal) {
        let returnValue = { outcome: 'failed' };
        const deadline = Discovery._deadline(timeoutMs, signal);
        let response;
        try {
            response = await Discovery._request(fetchImpl, new URL(path, target.base).toString(), target, deadline.signal);
        }
        catch (error) {
            if (Discovery._isNamedError(error, 'TimeoutError')) {
                Log.line('models', 'model discovery timed out');
                returnValue = { outcome: 'timeout' };
            }
            else if (Discovery._isNamedError(error, 'AbortError')) {
                Log.line('models', 'model discovery cancelled by caller');
            }
            else {
                Log.line('models', 'model discovery failed: network error');
            }
        }
        if (response) {
            if (response.ok) {
                try {
                    const data = await Promise.race([response.json(), Discovery._abortRejection(deadline.signal)]);
                    const rows = Discovery._record(data)?.data;
                    if (Array.isArray(rows)) {
                        returnValue = { outcome: 'ok', models: read(rows) };
                    }
                    else {
                        Log.line('models', 'model discovery failed: malformed provider payload');
                    }
                }
                catch (error) {
                    if (Discovery._isNamedError(error, 'TimeoutError')) {
                        Log.line('models', 'model discovery timed out during response parsing');
                        returnValue = { outcome: 'timeout' };
                    }
                    else if (Discovery._isNamedError(error, 'AbortError')) {
                        Log.line('models', 'model discovery cancelled by caller');
                    }
                    else {
                        Log.line('models', 'model discovery failed: invalid response body');
                    }
                }
            }
            else {
                Log.line('models', `model discovery failed: status ${response.status}`);
            }
        }
        deadline.release();
        return returnValue;
    }
    static async levels(fetchImpl, target, model, timeoutMs, signal) {
        const origin = new URL(target.base).origin;
        const deadline = Discovery._deadline(timeoutMs, signal);
        const ask = async (path, read, body) => {
            let returnValue = {};
            try {
                const response = await Discovery._request(fetchImpl, origin + path, target, deadline.signal, body);
                if (response.ok) {
                    const data = await Promise.race([response.json(), Discovery._abortRejection(deadline.signal)]);
                    returnValue = read(Discovery._record(data) ?? {});
                }
            }
            catch (error) {
            }
            return returnValue;
        };
        const readings = await Promise.all([
            ask('/api/show', Discovery._ollama, { model: model }),
            ask('/api/v1/models', (data) => Discovery._lmStudio(data, model)),
            ask('/props', Discovery._llamaCpp)
        ]);
        deadline.release();
        const found = readings.find((reading) => !!reading.levels);
        if (!found) {
            Log.line('levels', 'no thinking levels reported');
        }
        return found ?? {};
    }
    static _ollama(data) {
        const thinking = Discovery._record(data.thinking);
        const values = thinking?.values;
        return Array.isArray(values) ? Discovery._reading(values.map((value) => false === value ? 'none' : value), thinking?.default) : {};
    }
    static _lmStudio(data, model) {
        const models = Array.isArray(data.models) ? data.models : [];
        const entry = models.map(Discovery._record).find((row) => model === row?.key);
        const reasoning = Discovery._record(Discovery._record(entry?.capabilities)?.reasoning);
        const options = reasoning?.allowed_options;
        return Array.isArray(options) ? Discovery._reading(options.filter((option) => 'on' !== option).map((option) => 'off' === option ? 'none' : option), reasoning?.default) : {};
    }
    static _llamaCpp(data) {
        const listed = Discovery._record(data.chat_template_caps)?.reasoning_effort_levels;
        const reading = Array.isArray(listed) ? Discovery._reading(listed, undefined) : {};
        return reading.levels?.length ? Discovery._reading(['none', ...reading.levels], undefined) : {};
    }
    static _reading(listed, declaredDefault, excluded) {
        let returnValue = {};
        const names = listed.filter((name) => 'string' === typeof name && TextServices.levelPattern.test(name));
        if (0 === listed.length || 0 < names.length) {
            const rank = (name) => {
                const position = TextServices.standardLevels.indexOf(name);
                return -1 === position ? TextServices.standardLevels.length : position;
            };
            const levels = [...new Set(names)].filter((name) => excluded !== name).sort((first, second) => rank(first) - rank(second));
            returnValue = { levels: levels };
            const wanted = false === declaredDefault || 'off' === declaredDefault ? 'none' : declaredDefault;
            const defaultLevel = levels.find((name) => wanted === name);
            if (defaultLevel) {
                returnValue.defaultLevel = defaultLevel;
            }
        }
        return returnValue;
    }
    static _textModels(rows) {
        const models = new Map();
        const cL1 = rows.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const row = Discovery._record(rows[iL1]);
            const id = 'string' === typeof row?.id ? row.id.trim() : '';
            const output = Discovery._record(row?.modalities)?.output ?? Discovery._record(row?.architecture)?.output_modalities;
            if (row && '' !== id && (!Array.isArray(output) || output.includes('text')) && !models.has(id)) {
                models.set(id, { id: id, ...Discovery.levelsOf(row) });
            }
        }
        return [...models.keys()].sort().map((id) => models.get(id));
    }
    static _record(value) {
        return 'object' === typeof value && value && !Array.isArray(value) ? value : undefined;
    }
    static _deadline(timeoutMs, callerSignal) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new DOMException('Model discovery timed out', 'TimeoutError')), timeoutMs);
        const onCallerAbort = () => controller.abort();
        callerSignal.addEventListener('abort', onCallerAbort);
        if (callerSignal.aborted) {
            controller.abort();
        }
        return {
            signal: controller.signal,
            release: () => {
                clearTimeout(timer);
                callerSignal.removeEventListener('abort', onCallerAbort);
            }
        };
    }
    static _request(fetchImpl, url, target, signal, body) {
        return Promise.race([fetchImpl(url, {
                method: body ? 'POST' : 'GET',
                headers: {
                    'Accept': 'application/json',
                    ...(body && { 'Content-Type': 'application/json' }),
                    ...('anthropic' === target.type ? { 'anthropic-version': '2023-06-01' } : {}),
                    ...('' === target.apiKey ? {} : 'anthropic' === target.type ? { 'x-api-key': target.apiKey } : { 'Authorization': `Bearer ${target.apiKey}` })
                },
                ...(body && { body: JSON.stringify(body) }),
                signal: signal
            }), Discovery._abortRejection(signal)]);
    }
    static _abortRejection(signal) {
        return new Promise((_resolve, reject) => {
            if (signal.aborted) {
                reject(signal.reason);
            }
            else {
                signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            }
        });
    }
    static _isNamedError(error, name) {
        return name === Discovery._record(error)?.name;
    }
}
//# sourceMappingURL=discovery.js.map