import type { Undefinedable } from './types.js';
export type TextServiceType = 'openai' | 'anthropic';
export interface TextModel {
    id: string;
    levels?: string[];
    defaultLevel?: string;
}
export interface LevelOption {
    value: string;
    label: string;
    selected: boolean;
}
export interface LevelChoices {
    options: LevelOption[];
    disabled: boolean;
    note: string;
}
export type ModelLevels = Pick<TextModel, 'levels' | 'defaultLevel'>;
export declare const textTypeLabels: Readonly<Record<TextServiceType, string>>;
export declare function levelChoices(model: Undefinedable<TextModel>, level: string): LevelChoices;
export declare function serviceName(service: {
    name: string;
    type: TextServiceType;
    url: string;
}): string;
export declare function isRecord(value: unknown): value is Record<string, unknown>;
export declare function parseLevels(payload: unknown): ModelLevels;
export declare function parseModels(payload: unknown): TextModel[];
