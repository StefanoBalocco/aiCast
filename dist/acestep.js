import { Log } from './log.js';
export class MultipartParser {
    static parseMixed(body, contentType) {
        let returnValue = [];
        const boundaryMatch = contentType.match(/boundary="?([^";]+)"?/);
        if (null !== boundaryMatch) {
            const boundary = boundaryMatch[1];
            const boundaryBytes = Buffer.from(`--${boundary}`);
            const closingBytes = Buffer.from(`--${boundary}--`);
            let currentPos = 0;
            const firstBoundaryPos = body.indexOf(boundaryBytes);
            if (-1 !== firstBoundaryPos) {
                currentPos = firstBoundaryPos + boundaryBytes.length;
                let done = false;
                while (!done && currentPos < body.length) {
                    if (currentPos + 2 <= body.length && 0x0d === body[currentPos] && 0x0a === body[currentPos + 1]) {
                        currentPos += 2;
                    }
                    const nextBoundaryPos = body.indexOf(boundaryBytes, currentPos);
                    if (-1 === nextBoundaryPos) {
                        done = true;
                    }
                    else {
                        const partData = body.subarray(currentPos, nextBoundaryPos);
                        const closingCheck = body.subarray(nextBoundaryPos, nextBoundaryPos + closingBytes.length);
                        if (closingCheck.equals(closingBytes)) {
                            if (partData.length > 0) {
                                const headerEndPos = partData.indexOf(Buffer.from([0x0d, 0x0a, 0x0d, 0x0a]));
                                if (-1 !== headerEndPos) {
                                    const headers = MultipartParser._parseHeaders(partData.subarray(0, headerEndPos));
                                    let data = partData.subarray(headerEndPos + 4);
                                    if (data.length >= 2 && 0x0d === data[data.length - 2] && 0x0a === data[data.length - 1]) {
                                        data = data.subarray(0, data.length - 2);
                                    }
                                    returnValue.push({ headers: headers, data: data });
                                }
                            }
                            done = true;
                        }
                        else {
                            const headerEndPos = partData.indexOf(Buffer.from([0x0d, 0x0a, 0x0d, 0x0a]));
                            if (-1 !== headerEndPos) {
                                const headers = MultipartParser._parseHeaders(partData.subarray(0, headerEndPos));
                                let data = partData.subarray(headerEndPos + 4);
                                if (data.length >= 2 && 0x0d === data[data.length - 2] && 0x0a === data[data.length - 1]) {
                                    data = data.subarray(0, data.length - 2);
                                }
                                returnValue.push({ headers: headers, data: data });
                            }
                            currentPos = nextBoundaryPos + boundaryBytes.length;
                        }
                    }
                }
            }
        }
        else {
            throw new Error('No boundary found in content-type');
        }
        return returnValue;
    }
    static _parseHeaders(headerBuffer) {
        let returnValue = {};
        const headerText = headerBuffer.toString('utf8');
        const lines = headerText.split('\r\n');
        const cL1 = lines.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const line = lines[iL1];
            const colonPos = line.indexOf(':');
            if (-1 !== colonPos) {
                const key = line.substring(0, colonPos).trim().toLowerCase();
                const value = line.substring(colonPos + 1).trim();
                returnValue[key] = value;
            }
        }
        return returnValue;
    }
}
export class AudioClientFactory {
    static create(config, fetchImpl, sleep) {
        let returnValue;
        if ('acestep.cpp' === config.api) {
            returnValue = new AceStepCppClient(config, fetchImpl, sleep);
        }
        else {
            returnValue = new AceStepClient(config, fetchImpl, sleep);
        }
        return returnValue;
    }
}
export class AceStepClient {
    _config;
    _fetch;
    _sleep;
    constructor(config, fetchImpl, sleep) {
        this._config = config;
        this._fetch = fetchImpl;
        this._sleep = sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    }
    async generate(request) {
        let returnValue = Buffer.alloc(0);
        const payload = {
            prompt: request.prompt,
            lyrics: undefined === request.lyrics ? '[inst]' : request.lyrics,
            vocal_language: request.vocalLanguage,
            audio_duration: (undefined === request.audioDuration) ? undefined : request.audioDuration,
            inference_steps: request.inferenceSteps,
            audio_format: 'mp3',
            batch_size: 1,
            thinking: false,
            sample_mode: false,
            use_format: false,
            seed: request.seed,
            use_random_seed: false
        };
        const headers = { 'Content-Type': 'application/json' };
        if ('' !== this._config.apiKey) {
            headers['Authorization'] = `Bearer ${this._config.apiKey}`;
        }
        const releaseUrl = this._config.url + '/release_task';
        Log.line('acestep', `request POST ${releaseUrl} duration=${request.audioDuration}s steps=${request.inferenceSteps} format=mp3 seed=${request.seed}`);
        const releaseResponse = await this._fetch(releaseUrl, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload)
        });
        if (releaseResponse.ok) {
            const releaseData = await releaseResponse.json();
            const typedRelease = releaseData;
            const taskData = typedRelease.data;
            const taskId = ('string' === typeof taskData) ? taskData : taskData?.task_id;
            Log.line('acestep', `response ${releaseResponse.status}, task_id=${taskId ?? 'MISSING'}`);
            if (taskId) {
                const deadline = Date.now() + 10 * 60 * 1000;
                let done = false;
                let filePath = '';
                let pollError;
                while (!done && Date.now() < deadline && undefined === pollError) {
                    await this._sleep(2000);
                    const queryUrl = this._config.url + '/query_result';
                    const queryPayload = { task_id: taskId };
                    const queryResponse = await this._fetch(queryUrl, {
                        method: 'POST',
                        headers: headers,
                        body: JSON.stringify(queryPayload)
                    });
                    if (queryResponse.ok) {
                        const queryData = await queryResponse.json();
                        const typedQuery = queryData;
                        const status = typedQuery.code;
                        Log.line('acestep', `poll task ${taskId} code=${String(status)}`);
                        if (1 === status) {
                            done = true;
                            let result = typedQuery.data;
                            if ('string' === typeof result) {
                                result = JSON.parse(result);
                            }
                            filePath = result?.file ?? '';
                            Log.line('acestep', `task completed, file=${filePath}`);
                        }
                        else if (2 === status) {
                            pollError = `AceStep task failed: ${typedQuery.error ?? 'unknown error'}`;
                        }
                    }
                    else {
                        Log.line('acestep', `response ${queryResponse.status} from query_result`);
                        pollError = `AceStep query_result failed: ${queryResponse.status}`;
                    }
                }
                if (undefined !== pollError) {
                    throw new Error(pollError);
                }
                if (!done) {
                    throw new Error('AceStep polling timeout');
                }
                const downloadUrl = `${this._config.url}${filePath}`;
                const downloadResponse = await this._fetch(downloadUrl, {
                    headers: { Authorization: headers['Authorization'] ?? '' }
                });
                if (downloadResponse.ok) {
                    const buffer = await downloadResponse.arrayBuffer();
                    returnValue = Buffer.from(buffer);
                    Log.line('acestep', `downloaded ${returnValue.length} bytes`);
                }
                else {
                    Log.line('acestep', `response ${downloadResponse.status} from download`);
                    throw new Error(`AceStep download failed: ${downloadResponse.status}`);
                }
            }
            else {
                throw new Error('No task_id in release_task response');
            }
        }
        else {
            Log.line('acestep', `response ${releaseResponse.status} from release_task`);
            throw new Error(`AceStep release_task failed: ${releaseResponse.status}`);
        }
        return returnValue;
    }
}
export class AceStepCppClient {
    _config;
    _fetch;
    _sleep;
    constructor(config, fetchImpl, sleep) {
        this._config = config;
        this._fetch = fetchImpl;
        this._sleep = sleep ?? (async (ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    }
    async generate(request) {
        let returnValue = Buffer.alloc(0);
        const payload = {
            caption: request.prompt,
            lyrics: undefined === request.lyrics ? '[Instrumental]' : request.lyrics,
            vocal_language: request.vocalLanguage,
            duration: (undefined === request.audioDuration) ? undefined : request.audioDuration,
            inference_steps: request.inferenceSteps,
            output_format: 'mp3',
            seed: request.seed,
            synth_batch_size: 1
        };
        if (undefined !== request.quality) {
            payload.quality = request.quality;
        }
        const headers = { 'Content-Type': 'application/json' };
        if ('' !== this._config.apiKey) {
            headers['Authorization'] = `Bearer ${this._config.apiKey}`;
        }
        const synthUrl = this._config.url + '/synth';
        Log.line('acestep.cpp', `request POST ${synthUrl} duration=${request.audioDuration}s steps=${request.inferenceSteps} format=mp3 seed=${request.seed} quality=${undefined === request.quality ? 'default' : String(request.quality)}`);
        const synthResponse = await this._fetch(synthUrl, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload)
        });
        if (synthResponse.ok) {
            const synthData = await synthResponse.json();
            const jobId = synthData.id;
            Log.line('acestep.cpp', `response ${synthResponse.status}, id=${jobId ?? 'MISSING'}`);
            if (jobId) {
                const deadline = Date.now() + 10 * 60 * 1000;
                let done = false;
                let pollError;
                while (!done && Date.now() < deadline && undefined === pollError) {
                    await this._sleep(2000);
                    const jobUrl = `${this._config.url}/job?id=${encodeURIComponent(jobId)}`;
                    const jobResponse = await this._fetch(jobUrl);
                    if (jobResponse.ok) {
                        const jobData = (await jobResponse.json());
                        if ('done' === jobData.status) {
                            done = true;
                            Log.line('acestep.cpp', `poll job ${jobId} status=${jobData.status}`);
                        }
                        else if ('running' !== jobData.status) {
                            pollError = `AceStepCpp job ${jobData.status}`;
                        }
                    }
                    else {
                        Log.line('acestep.cpp', `response ${jobResponse.status} from job query`);
                        pollError = `AceStepCpp job query failed: ${jobResponse.status}`;
                    }
                }
                if (undefined !== pollError) {
                    throw new Error(pollError);
                }
                if (!done) {
                    throw new Error('AceStepCpp polling timeout');
                }
                const resultUrl = `${this._config.url}/job?id=${encodeURIComponent(jobId)}&result=1`;
                const resultResponse = await this._fetch(resultUrl);
                if (resultResponse.ok) {
                    const contentType = resultResponse.headers.get('content-type') ?? '';
                    const resultBody = await resultResponse.arrayBuffer();
                    const resultBuffer = Buffer.from(resultBody);
                    if (contentType.includes('multipart')) {
                        const parts = MultipartParser.parseMixed(resultBuffer, contentType);
                        let foundAudio = false;
                        const cL1 = parts.length;
                        for (let iL1 = 0; iL1 < cL1 && !foundAudio; iL1++) {
                            const part = parts[iL1];
                            if (part.headers['content-type']?.startsWith('audio/')) {
                                returnValue = part.data;
                                foundAudio = true;
                            }
                        }
                        if (0 === returnValue.length) {
                            throw new Error('No audio part in multipart response');
                        }
                    }
                    else {
                        returnValue = resultBuffer;
                    }
                    Log.line('acestep.cpp', `downloaded ${returnValue.length} bytes`);
                }
                else {
                    Log.line('acestep.cpp', `response ${resultResponse.status} from result fetch`);
                    throw new Error(`AceStepCpp result fetch failed: ${resultResponse.status}`);
                }
            }
            else {
                throw new Error('No id in synth response');
            }
        }
        else {
            Log.line('acestep.cpp', `response ${synthResponse.status} from synth`);
            throw new Error(`AceStepCpp synth failed: ${synthResponse.status}`);
        }
        return returnValue;
    }
}
//# sourceMappingURL=acestep.js.map