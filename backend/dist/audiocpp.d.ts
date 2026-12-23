import type { AudioEndpointConfig } from './keys.js';
import type { AudioClient, AudioRequest } from './audio.js';
export interface AudioCppOption {
    name: string;
    min?: number;
    max?: number;
    required?: boolean;
}
export interface AudioCppModel {
    id: string;
    mode: string;
    params: AudioCppOption[];
}
export type AudioCppOptions = Record<string, string | number | boolean>;
export declare class AudioCppClient implements AudioClient {
    static readonly modelsPath: string;
    private _config;
    private _fetch;
    private _limit;
    constructor(config: AudioEndpointConfig, fetchImpl: typeof fetch, limitMs?: number);
    static options(model: AudioCppModel, request: AudioRequest): AudioCppOptions;
    static models(rows: unknown[]): AudioCppModel[];
    static offered(rows: unknown[]): Array<{
        id: string;
    }>;
    generate(request: AudioRequest): Promise<Buffer>;
    private _model;
}
