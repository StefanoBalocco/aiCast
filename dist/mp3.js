const bitrateTable = {
    1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
};
const samplerateTable = {
    0: [11025, 12000, 8000],
    1: [44100, 48000, 32000],
    2: [22050, 24000, 16000]
};
export class Mp3 {
    static audioDataOffset(data) {
        let returnValue = 0;
        if (10 <= data.length && 0x49 === data[0] && 0x44 === data[1] && 0x33 === data[2]) {
            const majorVersion = data[3];
            if (2 === majorVersion || 3 === majorVersion || 4 === majorVersion) {
                if (0 === (data[6] & 0x80) && 0 === (data[7] & 0x80) && 0 === (data[8] & 0x80) && 0 === (data[9] & 0x80)) {
                    const size = ((data[6] & 0x7f) << 21) | ((data[7] & 0x7f) << 14) | ((data[8] & 0x7f) << 7) | (data[9] & 0x7f);
                    returnValue = 10 + size;
                    if (4 === majorVersion && 0x10 === (data[5] & 0x10)) {
                        returnValue += 10;
                    }
                }
            }
        }
        return returnValue;
    }
    static frames(data) {
        let returnValue = [];
        let offset = Mp3.audioDataOffset(data);
        while (offset + 4 <= data.length) {
            if ((0xff === data[offset]) && ((0xe0 & data[offset + 1]) === 0xe0)) {
                const versionBits = (data[offset + 1] >> 3) & 3;
                let version = 0;
                let validVersion = false;
                if (3 === versionBits) {
                    version = 1;
                    validVersion = true;
                }
                else if (2 === versionBits) {
                    version = 2;
                    validVersion = true;
                }
                else if (0 === versionBits) {
                    version = 3;
                    validVersion = true;
                }
                if (validVersion) {
                    const layerBits = (data[offset + 1] >> 1) & 3;
                    if (1 === layerBits) {
                        const bitrateIndex = (data[offset + 2] >> 4) & 15;
                        if (0 !== bitrateIndex) {
                            const samplerateIndex = (data[offset + 2] >> 2) & 3;
                            const padding = (data[offset + 2] >> 1) & 1;
                            const bitrateKbps = bitrateTable[version][bitrateIndex];
                            const samplerate = samplerateTable[1 === version ? 1 : (3 === version ? 0 : 2)][samplerateIndex];
                            if (bitrateKbps && samplerate) {
                                let coefficient = 144;
                                let samples = 1152;
                                if (1 !== version) {
                                    coefficient = 72;
                                    samples = 576;
                                }
                                const frameLength = Math.floor((coefficient * bitrateKbps * 1000) / samplerate) + padding;
                                const durationMs = (samples * 1000) / samplerate;
                                if (offset + frameLength <= data.length) {
                                    returnValue.push({
                                        offset: offset,
                                        length: frameLength,
                                        durationMs: durationMs
                                    });
                                    offset += frameLength;
                                }
                                else {
                                    offset = data.length;
                                }
                            }
                            else {
                                offset++;
                            }
                        }
                        else {
                            offset++;
                        }
                    }
                    else {
                        offset++;
                    }
                }
                else {
                    offset++;
                }
            }
            else {
                offset++;
            }
        }
        return returnValue;
    }
}
//# sourceMappingURL=mp3.js.map