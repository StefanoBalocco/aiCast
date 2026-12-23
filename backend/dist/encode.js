import CodecParser from 'codec-parser';
export class AudioEncoding {
    static sniff(data) {
        let returnValue = 'unknown';
        if (data.length >= 4) {
            if (0xff === data[0] && (0xe0 & data[1]) === 0xe0) {
                returnValue = 'mp3';
            }
            else if ('RIFF' === data.toString('latin1', 0, 4) && data.length >= 12 && 'WAVE' === data.toString('latin1', 8, 12)) {
                returnValue = 'wav';
            }
            else if (0x49 === data[0] && 0x44 === data[1] && 0x33 === data[2]) {
                const parser = new CodecParser('audio/mpeg', { enableFrameCRC32: false });
                if (0 < parser.parseAll(data).length) {
                    returnValue = 'mp3';
                }
            }
            else if ('OggS' === data.toString('latin1', 0, 4)) {
            }
        }
        return returnValue;
    }
}
//# sourceMappingURL=encode.js.map