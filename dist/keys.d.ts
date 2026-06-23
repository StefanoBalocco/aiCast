import type { Undefinedable } from './types.js';
export declare class Keys {
    private static _instrumentalLiteral;
    static defaultLanguage: string;
    static bandKey(prompt: string, language: Undefinedable<string>): string;
    static themeKey(prompt: Undefinedable<string>): string;
}
export interface Band {
    prompt: string;
    language?: string;
    bandName: string;
    comment: string;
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
export type AudioApi = 'acestep' | 'acestep.cpp';
export interface AudioEndpointConfig extends EndpointConfig {
    api: AudioApi;
}
export interface TextEndpointConfig extends EndpointConfig {
    model: string;
    temperature?: number;
    reasoningEffort?: string;
}
export interface GenerationConfig {
    audioDuration: number;
    inferenceSteps: number;
    quality?: number;
    lookahead: number;
}
export interface Config {
    stationName: string;
    listen: ListenConfig;
    streamListen?: ListenConfig;
    dataDir: string;
    bands: Band[];
    themes: Theme[];
    audio: AudioEndpointConfig;
    text: TextEndpointConfig;
    generation: GenerationConfig;
}
