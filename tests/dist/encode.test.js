import test from 'ava';
import { AudioEncoding } from '#backend/encode.js';
test('sniff detects MP3 by magic bytes 0xFF 0xFB', (t) => {
    const buffer = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
    t.is(AudioEncoding.sniff(buffer), 'mp3');
});
test('sniff detects WAV by RIFF header', (t) => {
    const buffer = Buffer.concat([
        Buffer.from('RIFF'),
        Buffer.alloc(4),
        Buffer.from('WAVE')
    ]);
    t.is(AudioEncoding.sniff(buffer), 'wav');
});
test('sniff returns unknown for OggS', (t) => {
    const buffer = Buffer.from('OggS');
    t.is(AudioEncoding.sniff(buffer), 'unknown');
});
test('sniff returns unknown for 2-byte buffer', (t) => {
    const buffer = Buffer.from([0xff, 0xfb]);
    t.is(AudioEncoding.sniff(buffer), 'unknown');
});
test('sniff returns unknown for unrecognized format', (t) => {
    const buffer = Buffer.from([0x00, 0x00, 0x00, 0x00]);
    t.is(AudioEncoding.sniff(buffer), 'unknown');
});
function makeCompleteMpegFrame() {
    const byte2 = (9 << 4) | (0 << 2) | (0 << 1);
    const header = Buffer.from([0xff, 0xfb, byte2, 0x00]);
    const frameLen = Math.floor((144 * 128 * 1000) / 44100);
    return Buffer.concat([header, Buffer.alloc(frameLen - 4)]);
}
test('sniff detects MP3 preceded by ID3v2 tag', (t) => {
    const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40]);
    const tagPayload = Buffer.alloc(64, 0x00);
    const combined = Buffer.concat([id3Header, tagPayload, makeCompleteMpegFrame()]);
    t.is(AudioEncoding.sniff(combined), 'mp3');
});
test('sniff returns unknown for ID3v2 header with no MPEG frame at computed offset', (t) => {
    const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x20]);
    const tagPayload = Buffer.alloc(10, 0x00);
    const combined = Buffer.concat([id3Header, tagPayload]);
    t.is(AudioEncoding.sniff(combined), 'unknown');
});
test('sniff detects MP3 preceded by ID3v2.4 tag', (t) => {
    const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40]);
    const tagPayload = Buffer.alloc(64, 0x00);
    const combined = Buffer.concat([id3Header, tagPayload, makeCompleteMpegFrame()]);
    t.is(AudioEncoding.sniff(combined), 'mp3');
});
test('sniff detects MP3 preceded by ID3v2.4 tag with footer flag', (t) => {
    const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x00, 0x10, 0x00, 0x00, 0x00, 0x40]);
    const tagPayload = Buffer.alloc(64, 0x00);
    const footer = Buffer.alloc(10, 0x00);
    const combined = Buffer.concat([id3Header, tagPayload, footer, makeCompleteMpegFrame()]);
    t.is(AudioEncoding.sniff(combined), 'mp3');
});
test('sniff returns unknown for an ID3v2 tag followed by an incomplete MPEG frame', (t) => {
    const id3Header = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40]);
    const tagPayload = Buffer.alloc(64, 0x00);
    const truncatedFrame = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
    const combined = Buffer.concat([id3Header, tagPayload, truncatedFrame]);
    t.is(AudioEncoding.sniff(combined), 'unknown');
});
//# sourceMappingURL=encode.test.js.map