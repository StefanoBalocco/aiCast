import type { Config } from './keys.js';
export type ConfigPatchResult = {
    config: Config;
} | {
    errors: string[];
};
export declare class Settings {
    private static _audioApis;
    private static _text;
    private static _string;
    private static _boolean;
    private static _id;
    private static _listen;
    private static _bands;
    private static _themes;
    private static _service;
    private static _textSection;
    private static _schema;
    static check(raw: unknown): ConfigPatchResult;
    private static _duplicates;
    private static _isText;
    private static _field;
    private static _integer;
    private static _path;
}
