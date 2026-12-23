import type { TextServiceType } from './keys.js';
import type { Undefinedable } from './types.js';
export interface Levels {
    levels?: string[];
    defaultLevel?: string;
}
export interface TextModel extends Levels {
    id: string;
}
export type ListResult<T> = {
    outcome: 'ok';
    models: T[];
} | {
    outcome: 'timeout';
} | {
    outcome: 'failed';
};
export type ModelDiscoveryResult = ListResult<TextModel>;
export interface DiscoveryTarget {
    type: TextServiceType;
    base: string;
    apiKey: string;
}
export declare class Discovery {
    static base(url: unknown): Undefinedable<string>;
    static levelsOf(row: Record<string, unknown>): Levels;
    static models(fetchImpl: typeof fetch, target: DiscoveryTarget, timeoutMs: number, signal: AbortSignal): Promise<ModelDiscoveryResult>;
    static list<T>(fetchImpl: typeof fetch, target: DiscoveryTarget, path: string, read: (rows: unknown[]) => T[], timeoutMs: number, signal: AbortSignal): Promise<ListResult<T>>;
    static levels(fetchImpl: typeof fetch, target: DiscoveryTarget, model: string, timeoutMs: number, signal: AbortSignal): Promise<Levels>;
    private static _ollama;
    private static _lmStudio;
    private static _llamaCpp;
    private static _reading;
    private static _textModels;
    private static _record;
    private static _deadline;
    private static _request;
    private static _abortRejection;
    private static _isNamedError;
}
