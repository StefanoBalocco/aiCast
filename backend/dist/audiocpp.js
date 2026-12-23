import { AudioHttp } from './audio.js';
import { AudioEncoding } from './encode.js';
import { Failure } from './failure.js';
import { Log } from './log.js';
import { LongRequest } from './long-request.js';
export class AudioCppClient {
    static modelsPath = 'v1/models?include_params=true';
    _config;
    _fetch;
    _limit;
    constructor(config, fetchImpl, limitMs = 30 * 60 * 1000) {
        this._config = config;
        this._fetch = fetchImpl;
        this._limit = limitMs;
    }
    static options(model, request) {
        const values = new Map([
            ['lyrics', request.lyrics],
            ['language', request.vocalLanguage],
            ['duration_sec', request.audioDuration],
            ['num_inference_steps', request.inferenceSteps],
            ['seed', request.seed]
        ]);
        const returnValue = {};
        for (const option of model.params) {
            const value = values.get(option.name);
            if (undefined !== value) {
                returnValue[option.name] = 'number' === typeof value ? Math.min(Math.max(value, option.min ?? value), option.max ?? value) : value;
            }
        }
        return returnValue;
    }
    static models(rows) {
        return rows
            .filter((row) => 'string' === typeof row?.id)
            .map((row) => ({
            id: row.id,
            mode: row.mode ?? '',
            params: Array.isArray(row.params) ? row.params : []
        }));
    }
    static offered(rows) {
        return AudioCppClient.models(rows)
            .filter((model) => {
            const names = model.params.map((option) => option.name);
            return 'offline' === model.mode && names.includes('lyrics') && names.includes('duration_sec')
                && model.params.every((option) => true !== option.required || 'lyrics' === option.name);
        })
            .map((model) => ({ id: model.id }))
            .sort((first, second) => first.id < second.id ? -1 : 1);
    }
    async generate(request) {
        const model = await this._model();
        AudioHttp.logRequest(this._config, request, ` model=${Log.clean(model.id)}`);
        const signal = AbortSignal.timeout(this._limit);
        let response;
        try {
            response = await LongRequest.post(AudioHttp.url(this._config, '/v1/audio/speech'), AudioHttp.headers(this._config), JSON.stringify({
                model: model.id,
                input: request.prompt,
                response_format: 'mp3',
                options: AudioCppClient.options(model, request)
            }), signal);
        }
        catch (error) {
            throw signal.aborted ? new Failure('audio.cpp did not answer in time') : error;
        }
        if (!response.ok) {
            throw await AudioHttp.failure(this._config, response, true);
        }
        const returnValue = Buffer.from(await response.arrayBuffer());
        if ('wav' === AudioEncoding.sniff(returnValue)) {
            throw new Failure('audio.cpp answered with WAV: build its server with the mp3_encode module');
        }
        AudioHttp.logResult(this._config, returnValue);
        return returnValue;
    }
    async _model() {
        const response = await this._fetch(AudioHttp.url(this._config, `/${AudioCppClient.modelsPath}`), { headers: AudioHttp.headers(this._config) });
        if (!response.ok) {
            throw await AudioHttp.failure(this._config, response);
        }
        const rows = (await response.json()).data;
        const returnValue = AudioCppClient.models(Array.isArray(rows) ? rows : []).find((model) => this._config.model === model.id);
        if (!returnValue) {
            throw new Failure(`audio.cpp has no model ${Log.clean(this._config.model)}`);
        }
        return returnValue;
    }
}
//# sourceMappingURL=audiocpp.js.map