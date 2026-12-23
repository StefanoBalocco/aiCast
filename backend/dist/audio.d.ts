import type { AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
import { Failure } from './failure.js';
export interface AudioRequest {
    prompt: string;
    lyrics: string;
    vocalLanguage?: string;
    audioDuration: Undefinedable<number>;
    inferenceSteps?: number;
    seed: number;
    quality?: number;
}
export interface AudioClient {
    generate(request: AudioRequest): Promise<Buffer>;
}
export declare class AudioHttp {
    static url(config: AudioEndpointConfig, path: string): string;
    static headers(config: AudioEndpointConfig): Record<string, string>;
    static explanation(config: AudioEndpointConfig, text: string): string;
    static failure(config: AudioEndpointConfig, response: Response, carriesSong?: boolean): Promise<Failure>;
    static logRequest(config: AudioEndpointConfig, request: AudioRequest, detail?: string): void;
    static logResult(config: AudioEndpointConfig, audio: Buffer): void;
}
