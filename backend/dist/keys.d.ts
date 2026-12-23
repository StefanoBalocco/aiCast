import type { Undefinedable } from './types.js';
export declare class Keys {
    private static _instrumentalLiteral;
    static defaultLanguage: string;
    static newId(): string;
    static themeKey(prompt: Undefinedable<string>): string;
}
export interface Band {
    id: string;
    name: string;
    style: string;
    description: string;
    language?: string;
}
export interface Theme {
    band: string;
    prompt?: string;
    enabled: boolean;
    audioDuration?: number;
}
export interface ListenConfig {
    host: string;
    port: number;
}
export interface EndpointConfig {
    url: string;
    apiKey: string;
}
export type AudioApi = 'acestep' | 'acestep.cpp' | 'audio.cpp';
export interface AudioEndpointConfig extends EndpointConfig {
    api: AudioApi;
    model: string;
}
export type TextServiceType = 'openai' | 'anthropic';
export interface TextService {
    id: string;
    enabled: boolean;
    name: string;
    type: TextServiceType;
    url: string;
    apiKey: string;
    model: string;
    reasoningEffort?: string;
    temperature?: number;
    sessionHeader?: boolean;
}
export interface TextConfig {
    active: string;
    services: TextService[];
}
export interface GenerationConfig {
    audioDuration: number;
    inferenceSteps?: number;
    quality?: number;
    lookahead: number;
    disableRejectedThemes?: boolean;
}
export interface Config {
    stationName: string;
    listen: ListenConfig;
    streamListen?: ListenConfig;
    dataDir: string;
    bands: Band[];
    themes: Theme[];
    audio: AudioEndpointConfig;
    text: TextConfig;
    generation: GenerationConfig;
}
