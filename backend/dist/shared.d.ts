import type { ConfigStore } from './config.js';
import { Llm } from './llm.js';
import type { Undefinedable } from './types.js';
export interface TextError {
    service: string;
    reason: string;
}
export declare class Shared {
    private static _instance;
    private _llm;
    private _textService;
    private _textErrors;
    private constructor();
    static get instance(): Shared;
    static applyConfig(store: ConfigStore): void;
    private _use;
    private _disable;
    private _report;
    get llm(): Undefinedable<Llm>;
    get textService(): Undefinedable<string>;
    get textErrors(): TextError[];
}
