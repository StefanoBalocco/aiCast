import { AudioHttp } from './audio.js';
import { Failure } from './failure.js';
import { MultipartParser } from './multipart.js';
class TaskClient {
    _config;
    _fetch;
    _sleep;
    constructor(config, fetchImpl, sleep) {
        this._config = config;
        this._fetch = fetchImpl;
        this._sleep = sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    }
    async _submit(path, payload) {
        return this._send(path, payload, true);
    }
    async _send(path, payload, carriesSong = false) {
        const response = await this._fetch(AudioHttp.url(this._config, path), {
            method: payload ? 'POST' : 'GET',
            headers: AudioHttp.headers(this._config),
            ...(payload && { body: JSON.stringify(payload) })
        });
        if (!response.ok) {
            throw await AudioHttp.failure(this._config, response, carriesSong);
        }
        return response;
    }
    async _poll(ask) {
        const deadline = Date.now() + 10 * 60 * 1000;
        let returnValue;
        while (undefined === returnValue && Date.now() < deadline) {
            await this._sleep(2000);
            returnValue = await ask();
        }
        if (undefined === returnValue) {
            throw new Failure(`${this._config.api} polling timeout`);
        }
        return returnValue;
    }
}
export class AceStepClient extends TaskClient {
    async generate(request) {
        AudioHttp.logRequest(this._config, request);
        const release = await this._submit('/release_task', {
            prompt: request.prompt,
            lyrics: request.lyrics,
            vocal_language: request.vocalLanguage,
            audio_duration: request.audioDuration,
            inference_steps: request.inferenceSteps,
            audio_format: 'mp3',
            batch_size: 1,
            thinking: false,
            sample_mode: false,
            use_format: false,
            seed: request.seed,
            use_random_seed: false
        });
        const taskId = (await release.json()).data?.task_id;
        if (!taskId) {
            throw new Failure('No task_id in release_task response');
        }
        const file = await this._poll(async () => {
            let returnValue;
            const query = await this._send('/query_result', { task_id_list: [taskId] });
            const task = (await query.json()).data?.find((entry) => taskId === entry.task_id);
            if (1 === task?.status || 2 === task?.status) {
                const result = JSON.parse(task.result || '[]')[0];
                if (2 === task.status) {
                    throw new Failure(`AceStep task failed: ${AudioHttp.explanation(this._config, result?.error || 'no explanation')}`);
                }
                returnValue = result?.file ?? '';
            }
            return returnValue;
        });
        const returnValue = Buffer.from(await (await this._send(file)).arrayBuffer());
        AudioHttp.logResult(this._config, returnValue);
        return returnValue;
    }
}
export class AceStepCppClient extends TaskClient {
    async generate(request) {
        AudioHttp.logRequest(this._config, request);
        const synth = await this._submit('/synth', {
            caption: request.prompt,
            lyrics: request.lyrics,
            vocal_language: request.vocalLanguage,
            duration: request.audioDuration,
            inference_steps: request.inferenceSteps,
            output_format: 'mp3',
            seed: request.seed,
            synth_batch_size: 1,
            quality: request.quality
        });
        const jobId = (await synth.json()).id;
        if (!jobId) {
            throw new Failure('No id in synth response');
        }
        const job = `/job?id=${encodeURIComponent(jobId)}`;
        await this._poll(async () => {
            const { status, error } = await (await this._send(job)).json();
            if ('done' !== status && 'running' !== status) {
                throw new Failure(`acestep.cpp job ${AudioHttp.explanation(this._config, `${status}${error ? `: ${error}` : ''}`)}`);
            }
            return 'done' === status ? true : undefined;
        });
        const result = await this._send(`${job}&result=1`);
        const contentType = result.headers.get('content-type') ?? '';
        let returnValue = Buffer.from(await result.arrayBuffer());
        if (contentType.includes('multipart')) {
            const audio = MultipartParser.parseMixed(returnValue, contentType).find((part) => true === part.headers['content-type']?.startsWith('audio/'));
            if (!audio?.data.length) {
                throw new Failure('No audio part in multipart response');
            }
            returnValue = audio.data;
        }
        AudioHttp.logResult(this._config, returnValue);
        return returnValue;
    }
}
//# sourceMappingURL=acestep.js.map