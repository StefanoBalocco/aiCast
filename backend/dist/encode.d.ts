export type AudioFormat = 'mp3' | 'wav' | 'unknown';
export declare class AudioEncoding {
    static sniff(data: Buffer): AudioFormat;
}
