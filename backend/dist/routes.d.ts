import { Hono } from 'hono';
import { ConfigStore } from './config.js';
import type { StateStore } from './state.js';
import type { Broadcaster } from './broadcaster.js';
import type { Generator } from './generator.js';
import type { Undefinedable } from './types.js';
import type { Llm } from './llm.js';
import { AsyncQueue } from './queue.js';
export interface AppDeps {
    configStore: ConfigStore;
    stateStore: StateStore;
    broadcaster: Broadcaster;
    generator: Generator;
    fetchImpl: typeof fetch;
    wwwDir: string;
    llmQueue: AsyncQueue;
    llm: () => Undefinedable<Llm>;
    includeStream?: boolean;
    discoveryTimeoutMs?: number;
}
export declare class Routes {
    static createApp(deps: AppDeps): Hono;
    private static _installErrorHandler;
    private static _modelsReply;
    private static _isPlainObject;
    private static _body;
    private static _trimmed;
    private static _merged;
    private static _themeRow;
    private static _bandResponse;
    private static _themeResponse;
    private static _isSlot;
    private static _textRequest;
    private static _textResponse;
    private static _savedEndpoint;
    private static _mergeText;
    private static _withoutKey;
    private static _apiKeyFor;
    private static _registerStream;
    static createStreamApp(deps: AppDeps): Hono;
}
