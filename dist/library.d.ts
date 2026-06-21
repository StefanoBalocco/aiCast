import type { Undefinedable } from './types.js';
export declare class Library {
    private _directory;
    constructor(directory: string);
    static fileStem(bKey: string, tKey: string, index: number): string;
    pathFor(bKey: string, tKey: string, index: number, extension: string): string;
    scanIndexes(bKey: string, tKey: string): Promise<Set<number>>;
    scanTxtIndexes(bKey: string, tKey: string): Promise<Set<number>>;
    nextReady(bKey: string, tKey: string, lastPlayed: number): Promise<Undefinedable<number>>;
    countReady(bKey: string, tKey: string, lastPlayed: number): Promise<number>;
    allocateIndex(bKey: string, tKey: string, lastPlayed: number): Promise<number>;
    hasMp3(bKey: string, tKey: string, index: number): Promise<boolean>;
    hasTxt(bKey: string, tKey: string, index: number): Promise<boolean>;
    findOrphans(bKey: string, tKey: string): Promise<number[]>;
    deleteTxtOrphans(bKey: string, tKey: string): Promise<number[]>;
}
