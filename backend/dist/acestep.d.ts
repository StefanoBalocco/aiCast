import type { AudioEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
import type { AudioClient, AudioRequest } from './audio.js';
declare abstract class TaskClient implements AudioClient {
    protected _config: AudioEndpointConfig;
    private _fetch;
    private _sleep;
    constructor(config: AudioEndpointConfig, fetchImpl: typeof fetch, sleep?: (ms: number) => Promise<void>);
    abstract generate(request: AudioRequest): Promise<Buffer>;
    protected _submit(path: string, payload: object): Promise<Response>;
    protected _send(path: string, payload?: object, carriesSong?: boolean): Promise<Response>;
    protected _poll<T>(ask: () => Promise<Undefinedable<T>>): Promise<T>;
}
export declare class AceStepClient extends TaskClient {
    generate(request: AudioRequest): Promise<Buffer>;
}
export declare class AceStepCppClient extends TaskClient {
    generate(request: AudioRequest): Promise<Buffer>;
}
export {};
