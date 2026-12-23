import { Failure } from './failure.js';
export class MultipartParser {
    static parseMixed(body, contentType) {
        const boundary = contentType.match(/boundary="?([^";]+)"?/)?.[1];
        if (!boundary) {
            throw new Failure('No boundary found in content-type');
        }
        const returnValue = [];
        const delimiter = Buffer.from(`--${boundary}`);
        let start = body.indexOf(delimiter);
        let end = -1 === start ? -1 : body.indexOf(delimiter, start + delimiter.length);
        while (-1 !== end) {
            const part = body.subarray(start + delimiter.length, end);
            const headerEnd = part.indexOf('\r\n\r\n');
            if (-1 !== headerEnd) {
                const data = part.subarray(headerEnd + 4);
                returnValue.push({
                    headers: MultipartParser._parseHeaders(part.subarray(0, headerEnd)),
                    data: data.subarray(0, data.length - ('\r\n' === data.toString('latin1', data.length - 2) ? 2 : 0))
                });
            }
            start = end;
            end = body.indexOf(delimiter, start + delimiter.length);
        }
        return returnValue;
    }
    static _parseHeaders(headers) {
        return Object.fromEntries(headers.toString('utf8').split('\r\n')
            .filter((line) => line.includes(':'))
            .map((line) => {
            const colon = line.indexOf(':');
            return [line.substring(0, colon).trim().toLowerCase(), line.substring(colon + 1).trim()];
        }));
    }
}
//# sourceMappingURL=multipart.js.map