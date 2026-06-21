import { type TextEndpointConfig } from './keys.js';
import type { Undefinedable } from './types.js';
export interface LlmSong {
    title: string;
    lyrics: Undefinedable<string>;
}
export declare class LlmClient {
    private static system;
    private _config;
    private _fetch;
    constructor(config: TextEndpointConfig, fetchImpl: typeof fetch);
    static songFromResponse(raw: string, withLyrics: boolean): LlmSong;
    static nameFromResponse(raw: string): string;
    bandName(prompt: string, language: string): Promise<string>;
    song(prompt: string, language: string, theme: Undefinedable<string>, durationSeconds: number): Promise<LlmSong>;
    private _chat;
}
