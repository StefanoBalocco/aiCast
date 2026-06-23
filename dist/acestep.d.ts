import { type AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
export interface AceStepRequest {
    prompt: string;
    lyrics: Undefinedable<string>;
    vocalLanguage?: string;
    audioDuration: Undefinedable<number>;
    inferenceSteps: number;
    seed: number;
    quality?: number;
}
export interface AudioClient {
    generate(request: AceStepRequest): Promise<Buffer>;
}
export interface MultipartPart {
    headers: Record<string, string>;
    data: Buffer;
}
export declare class MultipartParser {
    static parseMixed(body: Buffer, contentType: string): MultipartPart[];
    private static _parseHeaders;
}
export declare class AudioClientFactory {
    static create(config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: (ms: number) => Promise<void>): AudioClient;
}
export declare class AceStepClient implements AudioClient {
    private _config;
    private _fetch;
    private _sleep;
    constructor(config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: (ms: number) => Promise<void>);
    generate(request: AceStepRequest): Promise<Buffer>;
}
export declare class AceStepCppClient implements AudioClient {
    private _config;
    private _fetch;
    private _sleep;
    constructor(config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: (ms: number) => Promise<void>);
    generate(request: AceStepRequest): Promise<Buffer>;
}
