import { Failure, Rejection } from './failure.js';
import { Log } from './log.js';
export class AudioHttp {
    static url(config, path) {
        return config.url.replace(/\/+$/, '') + path;
    }
    static headers(config) {
        return {
            'Content-Type': 'application/json',
            ...('' !== config.apiKey && { 'Authorization': `Bearer ${config.apiKey}` })
        };
    }
    static explanation(config, text) {
        return Log.clean('' === config.apiKey ? text : text.replaceAll(config.apiKey, '***'));
    }
    static async failure(config, response, carriesSong = false) {
        const body = await response.text();
        let message;
        try {
            const data = JSON.parse(body);
            message = data.error?.message ?? data.error ?? data.detail;
        }
        catch (error) {
        }
        const text = `${config.api} answered ${response.status}: ${AudioHttp.explanation(config, 'string' === typeof message ? message : body)}`;
        return carriesSong && (400 === response.status || 422 === response.status) ? new Rejection(text) : new Failure(text);
    }
    static logRequest(config, request, detail = '') {
        Log.line(config.api, `request${detail} duration=${request.audioDuration}s steps=${request.inferenceSteps ?? 'default'} seed=${request.seed}`);
    }
    static logResult(config, audio) {
        Log.line(config.api, `received ${audio.length} bytes`);
    }
}
//# sourceMappingURL=audio.js.map