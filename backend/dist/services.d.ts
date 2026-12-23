import type { TextConfig, TextService, TextServiceType } from './keys.js';
import type { Undefinedable } from './types.js';
export declare class TextServices {
    static readonly types: readonly TextServiceType[];
    static readonly standardLevels: readonly string[];
    static readonly levelPattern: RegExp;
    static baseUrl(service: Pick<TextService, 'url'>): string;
    static usable(text: TextConfig): Undefinedable<TextService>;
}
