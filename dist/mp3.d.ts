export interface Mp3Frame {
    offset: number;
    length: number;
    durationMs: number;
}
export declare class Mp3 {
    static audioDataOffset(data: Buffer): number;
    static frames(data: Buffer): Mp3Frame[];
}
