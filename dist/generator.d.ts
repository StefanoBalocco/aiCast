import { type ConfigStore } from './config.js';
import { type StateStore } from './state.js';
import { Library } from './library.js';
import { type AudioEndpointConfig, type TextEndpointConfig } from './keys.js';
import { LlmClient } from './llm.js';
import { type AudioClient } from './acestep.js';
import { AsyncQueue } from './queue.js';
export interface GeneratorDeps {
    configStore: ConfigStore;
    stateStore: StateStore;
    library: Library;
    fetchImpl: typeof fetch;
    hasListeners: () => boolean;
    onSongReady: () => void;
    sleep?: (ms: number) => Promise<void>;
    llmFactory?: (config: TextEndpointConfig, fetchImpl: typeof fetch) => LlmClient;
    audioFactory?: (config: AudioEndpointConfig, fetchImpl: typeof fetch) => AudioClient;
    llmQueue?: AsyncQueue;
    audioQueue?: AsyncQueue;
}
export declare class Generator {
    private _configStore;
    private _stateStore;
    private _library;
    private _fetchImpl;
    private _hasListeners;
    private _onSongReady;
    private _sleep;
    private _llmFactory;
    private _audioFactory;
    private _llmQueue;
    private _audioQueue;
    private _generating;
    private _plannedKeys;
    constructor(deps: GeneratorDeps);
    get generating(): boolean;
    get llmQueue(): AsyncQueue;
    get audioQueue(): AsyncQueue;
    readyCount(): Promise<number>;
    kick(): void;
    private _plannedCountForSlot;
    private _loop;
    private _scheduleOne;
    private _generateAudioForIndex;
}
