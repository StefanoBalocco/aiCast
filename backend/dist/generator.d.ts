import type { ConfigStore } from './config.js';
import type { StateStore } from './state.js';
import { Library } from './library.js';
import type { AudioEndpointConfig } from './keys.js';
import type { Llm } from './llm.js';
import type { AudioClient } from './audio.js';
import type { Undefinedable } from './types.js';
import { AsyncQueue } from './queue.js';
export interface ThemeError {
    band: string;
    themeKey: string;
    reason: string;
}
export interface GeneratorDeps {
    configStore: ConfigStore;
    stateStore: StateStore;
    library: Library;
    fetchImpl: typeof fetch;
    hasListeners: () => boolean;
    onSongReady: () => void;
    sleep?: (ms: number) => Promise<void>;
    llm: () => Undefinedable<Llm>;
    audioFactory?: (config: AudioEndpointConfig, fetchImpl: typeof fetch) => AudioClient;
    llmQueue?: AsyncQueue;
    audioQueue?: AsyncQueue;
}
export declare class Generator {
    private static readonly _retryDelay;
    private _configStore;
    private _stateStore;
    private _library;
    private _fetchImpl;
    private _hasListeners;
    private _onSongReady;
    private _sleep;
    private _llm;
    private _audioFactory;
    private _llmQueue;
    private _audioQueue;
    private _generating;
    private _wake;
    private _plannedKeys;
    private _audioError;
    private _themeErrors;
    private _passedOver;
    constructor(deps: GeneratorDeps);
    get generating(): boolean;
    get audioError(): Undefinedable<string>;
    get themeErrors(): ThemeError[];
    clearThemeErrors(): void;
    clearAudioError(): void;
    get llmQueue(): AsyncQueue;
    get audioQueue(): AsyncQueue;
    readyCount(): Promise<number>;
    kick(): void;
    private _loop;
    private _scheduleOne;
    private _writeText;
    private _client;
    private _bandName;
    private _enqueueAudio;
    private _generateAudioForIndex;
    private _store;
    private _turnThemeOff;
    private _passOver;
    private _isPassedOver;
    private static _themeId;
    private static _mpegAudio;
}
