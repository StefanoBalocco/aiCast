import { Hono } from 'hono';
import { ConfigStore } from './config.js';
import { type StateStore } from './state.js';
import { type Broadcaster } from './broadcaster.js';
import { type Generator } from './generator.js';
import { AsyncQueue } from './queue.js';
export interface AppDeps {
    configStore: ConfigStore;
    stateStore: StateStore;
    broadcaster: Broadcaster;
    generator: Generator;
    fetchImpl: typeof fetch;
    publicDir: string;
    llmQueue: AsyncQueue;
    includeStream?: boolean;
}
export declare class Routes {
    static createApp(deps: AppDeps): Hono;
    private static _registerStream;
    static createStreamApp(deps: AppDeps): Hono;
}
