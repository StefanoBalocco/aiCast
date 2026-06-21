import test from 'ava';
import { Mp3 } from '#dist/mp3.js';
function makeFrame(bitrateIndex, samplerateIndex, padding = 0) {
    const byte2 = (bitrateIndex << 4) | (samplerateIndex << 2) | (padding << 1);
    return Buffer.from([0xff, 0xfb, byte2, 0x00]);
}
function frameLength(bitrateIndex, samplerateIndex, padding = 0) {
    const bitrateTable = {
        1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
    };
    const samplerateTable = {
        1: [44100, 48000, 32000]
    };
    const bitrateKbps = bitrateTable[1][bitrateIndex];
    const samplerate = samplerateTable[1][samplerateIndex];
    return Math.floor((144 * bitrateKbps * 1000) / samplerate) + padding;
}
test('audioDataOffset returns 0 for buffer with no ID3', (t) => {
    const buffer = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    t.is(Mp3.audioDataOffset(buffer), 0);
});
test('audioDataOffset returns 0 for short buffer', (t) => {
    const buffer = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00]);
    t.is(Mp3.audioDataOffset(buffer), 0);
});
test('audioDataOffset returns 30 for ID3v2.3 size 20', (t) => {
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'latin1');
    header[3] = 0x03;
    header[4] = 0x00;
    header[5] = 0x00;
    const tagDataSize = 20;
    header[6] = (tagDataSize >>> 21) & 0x7f;
    header[7] = (tagDataSize >>> 14) & 0x7f;
    header[8] = (tagDataSize >>> 7) & 0x7f;
    header[9] = tagDataSize & 0x7f;
    t.is(Mp3.audioDataOffset(header), 30);
});
test('audioDataOffset returns 30 for ID3v2.4 size 20', (t) => {
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'latin1');
    header[3] = 0x04;
    header[4] = 0x00;
    header[5] = 0x00;
    const tagDataSize = 20;
    header[6] = (tagDataSize >>> 21) & 0x7f;
    header[7] = (tagDataSize >>> 14) & 0x7f;
    header[8] = (tagDataSize >>> 7) & 0x7f;
    header[9] = tagDataSize & 0x7f;
    t.is(Mp3.audioDataOffset(header), 30);
});
test('audioDataOffset returns 40 for ID3v2.4 size 20 with footer flag', (t) => {
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'latin1');
    header[3] = 0x04;
    header[4] = 0x00;
    header[5] = 0x10;
    const tagDataSize = 20;
    header[6] = (tagDataSize >>> 21) & 0x7f;
    header[7] = (tagDataSize >>> 14) & 0x7f;
    header[8] = (tagDataSize >>> 7) & 0x7f;
    header[9] = tagDataSize & 0x7f;
    t.is(Mp3.audioDataOffset(header), 40);
});
test('audioDataOffset returns 0 for invalid synchsafe size byte', (t) => {
    const header = Buffer.alloc(10);
    header.write('ID3', 0, 'latin1');
    header[3] = 0x03;
    header[4] = 0x00;
    header[5] = 0x00;
    header[6] = 0x80;
    header[7] = 0x00;
    header[8] = 0x00;
    header[9] = 0x14;
    t.is(Mp3.audioDataOffset(header), 0);
});
test('frames with empty buffer returns empty array', (t) => {
    const result = Mp3.frames(Buffer.alloc(0));
    t.deepEqual(result, []);
});
test('frames with no valid frames returns empty array', (t) => {
    const buffer = Buffer.from([0x00, 0x00, 0x00, 0x00]);
    const result = Mp3.frames(buffer);
    t.deepEqual(result, []);
});
test('frames detects valid MPEG1 frame', (t) => {
    const frame = makeFrame(5, 0, 0);
    const len = frameLength(5, 0, 0);
    const buffer = Buffer.concat([frame, Buffer.alloc(len - 4)]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
    t.is(result[0].offset, 0);
    t.is(result[0].length, len);
    t.true(25 < result[0].durationMs && result[0].durationMs < 27);
});
test('frames stops at invalid frame', (t) => {
    const frame1 = makeFrame(5, 0, 0);
    const len = frameLength(5, 0, 0);
    const gap = Buffer.alloc(len - 4);
    const frame2 = Buffer.from([0x00, 0x00, 0x00, 0x00]);
    const buffer = Buffer.concat([frame1, gap, frame2]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
});
test('frames ignores ID3v1 trailer', (t) => {
    const frame = makeFrame(5, 0, 0);
    const len = frameLength(5, 0, 0);
    const buffer = Buffer.concat([frame, Buffer.alloc(len - 4), Buffer.from('TAG')]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
});
test('frames with truncated frame stops parsing', (t) => {
    const frame = makeFrame(5, 0, 0);
    const buffer = Buffer.concat([frame, Buffer.alloc(100)]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 0);
});
test('frames detects valid MPEG2.5 frame', (t) => {
    const byte2 = (5 << 4) | (0 << 2) | (0 << 1);
    const header = Buffer.from([0xff, 0xe3, byte2, 0x00]);
    const expectedLength = Math.floor((72 * 40 * 1000) / 11025);
    const buffer = Buffer.concat([header, Buffer.alloc(expectedLength - 4)]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
    t.is(result[0].offset, 0);
    t.is(result[0].length, expectedLength);
    t.true(52 < result[0].durationMs && result[0].durationMs < 53);
});
test('frames with multiple valid frames', (t) => {
    const frame1 = makeFrame(5, 0, 0);
    const frame2 = makeFrame(5, 0, 0);
    const len = frameLength(5, 0, 0);
    const buffer = Buffer.concat([frame1, Buffer.alloc(len - 4), frame2, Buffer.alloc(len - 4)]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 2);
});
test('frames skips ID3v2 header and finds audio frames', (t) => {
    const id3Header = Buffer.alloc(10);
    id3Header.write('ID3', 0, 'latin1');
    id3Header[3] = 0x03;
    id3Header[4] = 0x00;
    id3Header[5] = 0x00;
    const tagDataSize = 20;
    id3Header[6] = (tagDataSize >>> 21) & 0x7f;
    id3Header[7] = (tagDataSize >>> 14) & 0x7f;
    id3Header[8] = (tagDataSize >>> 7) & 0x7f;
    id3Header[9] = tagDataSize & 0x7f;
    const tagData = Buffer.alloc(tagDataSize);
    tagData[0] = 0xFF;
    tagData[1] = 0xFE;
    const byte2 = (9 << 4) | (0 << 2) | (0 << 1);
    const frameHeader = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 128 * 1000) / 44100);
    const frame = Buffer.concat([frameHeader, Buffer.alloc(frameLen - 4)]);
    const buffer = Buffer.concat([id3Header, tagData, frame]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
    t.is(result[0].offset, 10 + tagDataSize);
    t.is(result[0].length, frameLen);
});
test('frames skips ID3v2 even when tag data contains MP3-like sync bytes', (t) => {
    const id3Header = Buffer.alloc(10);
    id3Header.write('ID3', 0, 'latin1');
    id3Header[3] = 0x03;
    id3Header[4] = 0x00;
    id3Header[5] = 0x00;
    const tagDataSize = 16;
    id3Header[6] = (tagDataSize >>> 21) & 0x7f;
    id3Header[7] = (tagDataSize >>> 14) & 0x7f;
    id3Header[8] = (tagDataSize >>> 7) & 0x7f;
    id3Header[9] = tagDataSize & 0x7f;
    const tagData = Buffer.alloc(tagDataSize);
    tagData[0] = 0xFF;
    tagData[1] = 0xFB;
    tagData[2] = 0x90;
    const byte2 = (9 << 4) | (0 << 2) | (0 << 1);
    const frameHeader = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 128 * 1000) / 44100);
    const frame = Buffer.concat([frameHeader, Buffer.alloc(frameLen - 4)]);
    const buffer = Buffer.concat([id3Header, tagData, frame]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
    t.is(result[0].offset, 10 + tagDataSize);
});
test('frames skips ID3v2.4 header and finds audio frames', (t) => {
    const id3Header = Buffer.alloc(10);
    id3Header.write('ID3', 0, 'latin1');
    id3Header[3] = 0x04;
    id3Header[4] = 0x00;
    id3Header[5] = 0x00;
    const tagDataSize = 20;
    id3Header[6] = (tagDataSize >>> 21) & 0x7f;
    id3Header[7] = (tagDataSize >>> 14) & 0x7f;
    id3Header[8] = (tagDataSize >>> 7) & 0x7f;
    id3Header[9] = tagDataSize & 0x7f;
    const tagData = Buffer.alloc(tagDataSize);
    const byte2 = (9 << 4) | (0 << 2) | (0 << 1);
    const frameHeader = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 128 * 1000) / 44100);
    const frame = Buffer.concat([frameHeader, Buffer.alloc(frameLen - 4)]);
    const buffer = Buffer.concat([id3Header, tagData, frame]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
    t.is(result[0].offset, 10 + tagDataSize);
    t.is(result[0].length, frameLen);
});
test('frames skips ID3v2.4 with footer flag before audio frames', (t) => {
    const id3Header = Buffer.alloc(10);
    id3Header.write('ID3', 0, 'latin1');
    id3Header[3] = 0x04;
    id3Header[4] = 0x00;
    id3Header[5] = 0x10;
    const tagDataSize = 20;
    id3Header[6] = (tagDataSize >>> 21) & 0x7f;
    id3Header[7] = (tagDataSize >>> 14) & 0x7f;
    id3Header[8] = (tagDataSize >>> 7) & 0x7f;
    id3Header[9] = tagDataSize & 0x7f;
    const tagData = Buffer.alloc(tagDataSize);
    const footer = Buffer.alloc(10);
    const byte2 = (9 << 4) | (0 << 2) | (0 << 1);
    const frameHeader = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 128 * 1000) / 44100);
    const frame = Buffer.concat([frameHeader, Buffer.alloc(frameLen - 4)]);
    const buffer = Buffer.concat([id3Header, tagData, footer, frame]);
    const result = Mp3.frames(buffer);
    t.is(result.length, 1);
    t.is(result[0].offset, 10 + tagDataSize + 10);
    t.is(result[0].length, frameLen);
});
//# sourceMappingURL=mp3.test.js.map