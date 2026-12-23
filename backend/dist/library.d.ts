export declare class Library {
    private _directory;
    constructor(directory: string);
    static fileStem(bKey: string, tKey: string, index: number): string;
    pathFor(bKey: string, tKey: string, index: number, extension: string): string;
    has(bKey: string, tKey: string, index: number, extension: 'mp3' | 'txt'): Promise<boolean>;
    countReady(bKey: string, tKey: string, lastPlayed: number): Promise<number>;
}
