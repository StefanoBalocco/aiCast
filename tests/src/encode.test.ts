import test from 'ava';
import { AudioEncoding } from '#backend/encode.js';

test( 'sniff detects MP3 by magic bytes 0xFF 0xFB', ( t ) => {
	const buffer: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00 ] );
	t.is( AudioEncoding.sniff( buffer ), 'mp3' );
} );

test( 'sniff detects WAV by RIFF header', ( t ) => {
	const buffer: Buffer = Buffer.concat( [
		Buffer.from( 'RIFF' ),
		Buffer.alloc( 4 ),
		Buffer.from( 'WAVE' )
	] );
	t.is( AudioEncoding.sniff( buffer ), 'wav' );
} );

test( 'sniff returns unknown for OggS', ( t ) => {
	const buffer: Buffer = Buffer.from( 'OggS' );
	t.is( AudioEncoding.sniff( buffer ), 'unknown' );
} );

test( 'sniff returns unknown for 2-byte buffer', ( t ) => {
	const buffer: Buffer = Buffer.from( [ 0xff, 0xfb ] );
	t.is( AudioEncoding.sniff( buffer ), 'unknown' );
} );

test( 'sniff returns unknown for unrecognized format', ( t ) => {
	const buffer: Buffer = Buffer.from( [ 0x00, 0x00, 0x00, 0x00 ] );
	t.is( AudioEncoding.sniff( buffer ), 'unknown' );
} );

function makeCompleteMpegFrame(): Buffer {
	// MPEG1 Layer III, 128 kbps (index 9), 44100 Hz (index 0), no padding.
	// frame length = floor(144 * 128000 / 44100) = 417 bytes total
	const byte2: number = ( 9 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const header: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	const frameLen: number = Math.floor( ( 144 * 128 * 1000 ) / 44100 );
	return Buffer.concat( [ header, Buffer.alloc( frameLen - 4 ) ] );
}

test( 'sniff detects MP3 preceded by ID3v2 tag', ( t ) => {
	// ID3v2.3 header: "ID3" + version 03 00 + flags 00 + synchsafe size
	// Synchsafe size 64 = 0x00 0x00 0x00 0x40 → tag total = 10 + 64 = 74
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40 ] );
	const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
	// Valid MPEG1 Layer III frame at offset 74
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, makeCompleteMpegFrame() ] );
	t.is( AudioEncoding.sniff( combined ), 'mp3' );
} );

test( 'sniff returns unknown for ID3v2 header with no MPEG frame at computed offset', ( t ) => {
	// Synchsafe size 32 = 0x20 → tag total = 10 + 32 = 42, but data ends at 20 bytes
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x20 ] );
	const tagPayload: Buffer = Buffer.alloc( 10, 0x00 );
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload ] );
	t.is( AudioEncoding.sniff( combined ), 'unknown' );
} );

test( 'sniff detects MP3 preceded by ID3v2.4 tag', ( t ) => {
	// ID3v2.4 header: "ID3" + version 04 00 + flags 00 + synchsafe size 64
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40 ] );
	const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
	// Valid MPEG1 Layer III frame at offset 74
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, makeCompleteMpegFrame() ] );
	t.is( AudioEncoding.sniff( combined ), 'mp3' );
} );

test( 'sniff detects MP3 preceded by ID3v2.4 tag with footer flag', ( t ) => {
	// ID3v2.4 header: "ID3" + version 04 00 + flags 0x10 (footer) + synchsafe size 64
	// Total tag: 10 (header) + 64 (data) + 10 (footer) = 84
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x04, 0x00, 0x10, 0x00, 0x00, 0x00, 0x40 ] );
	const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
	const footer: Buffer = Buffer.alloc( 10, 0x00 );
	// Valid MPEG1 Layer III frame at offset 84
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, footer, makeCompleteMpegFrame() ] );
	t.is( AudioEncoding.sniff( combined ), 'mp3' );
} );

test( 'sniff returns unknown for an ID3v2 tag followed by an incomplete MPEG frame', ( t ) => {
	// A bare sync + header is not a complete frame, so it must not count as MP3.
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40 ] );
	const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
	const truncatedFrame: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00 ] );
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, truncatedFrame ] );
	t.is( AudioEncoding.sniff( combined ), 'unknown' );
} );

