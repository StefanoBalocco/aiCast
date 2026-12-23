import type { AudioEndpointConfig } from './keys.js';
import type { AudioClient } from './audio.js';
export declare class AudioClientFactory {
    static create(config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: (ms: number) => Promise<void>): AudioClient;
}
