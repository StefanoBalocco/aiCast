export interface MultipartPart {
    headers: Record<string, string>;
    data: Buffer;
}
export declare class MultipartParser {
    static parseMixed(body: Buffer, contentType: string): MultipartPart[];
    private static _parseHeaders;
}
