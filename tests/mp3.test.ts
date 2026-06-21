import test from 'ava';
import { Mp3 } from '#dist/mp3.js';

// Helper to build a valid MP3 frame header
function makeFrame( bitrateIndex: number, samplerateIndex: number, padding: number = 0 ): Buffer {
	// Frame header is 4 bytes:
	// Byte 0: 0xFF (sync)
	// Byte 1: 0xFB (sync + MPEG1 + Layer III)
	// Byte 2: bitrate index (4 bits) + samplerate index (2 bits) + padding (1 bit) + private (1 bit)
	// Byte 3: (frame flags)

	const byte2: number = ( bitrateIndex << 4 ) | ( samplerateIndex << 2 ) | ( padding << 1 );
	return Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
}

// Helper to calculate MP3 frame length
function frameLength( bitrateIndex: number, samplerateIndex: number, padding: number = 0 ): number {
	const bitrateTable: Record<number, number[]> = {
		1: [ 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 ]
	};
	const samplerateTable: Record<number, number[]> = {
		1: [ 44100, 48000, 32000 ]
	};

	const bitrateKbps: number = bitrateTable[ 1 ][ bitrateIndex ];
	const samplerate: number = samplerateTable[ 1 ][ samplerateIndex ];
	return Math.floor( ( 144 * bitrateKbps * 1000 ) / samplerate ) + padding;
}

test( 'audioDataOffset returns 0 for buffer with no ID3', ( t ) => {
	const buffer: Buffer = Buffer.from( [ 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00 ] );
	t.is( Mp3.audioDataOffset( buffer ), 0 );
} );

test( 'audioDataOffset returns 0 for short buffer', ( t ) => {
	const buffer: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00 ] );
	t.is( Mp3.audioDataOffset( buffer ), 0 );
} );

test( 'audioDataOffset returns 30 for ID3v2.3 size 20', ( t ) => {
	const header: Buffer = Buffer.alloc( 10 );
	header.write( 'ID3', 0, 'latin1' );
	header[ 3 ] = 0x03; // version 2.3
	header[ 4 ] = 0x00;
	header[ 5 ] = 0x00;
	const tagDataSize: number = 20;
	header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	header[ 9 ] = tagDataSize & 0x7f;
	t.is( Mp3.audioDataOffset( header ), 30 );
} );

test( 'audioDataOffset returns 30 for ID3v2.4 size 20', ( t ) => {
	const header: Buffer = Buffer.alloc( 10 );
	header.write( 'ID3', 0, 'latin1' );
	header[ 3 ] = 0x04; // version 2.4
	header[ 4 ] = 0x00;
	header[ 5 ] = 0x00;
	const tagDataSize: number = 20;
	header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	header[ 9 ] = tagDataSize & 0x7f;
	t.is( Mp3.audioDataOffset( header ), 30 );
} );

test( 'audioDataOffset returns 40 for ID3v2.4 size 20 with footer flag', ( t ) => {
	const header: Buffer = Buffer.alloc( 10 );
	header.write( 'ID3', 0, 'latin1' );
	header[ 3 ] = 0x04; // version 2.4
	header[ 4 ] = 0x00;
	header[ 5 ] = 0x10; // footer flag set
	const tagDataSize: number = 20;
	header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	header[ 9 ] = tagDataSize & 0x7f;
	t.is( Mp3.audioDataOffset( header ), 40 );
} );

test( 'audioDataOffset returns 0 for invalid synchsafe size byte', ( t ) => {
	const header: Buffer = Buffer.alloc( 10 );
	header.write( 'ID3', 0, 'latin1' );
	header[ 3 ] = 0x03; // version 2.3
	header[ 4 ] = 0x00;
	header[ 5 ] = 0x00;
	header[ 6 ] = 0x80; // high bit set — invalid synchsafe
	header[ 7 ] = 0x00;
	header[ 8 ] = 0x00;
	header[ 9 ] = 0x14;
	t.is( Mp3.audioDataOffset( header ), 0 );
} );

test( 'frames with empty buffer returns empty array', ( t ) => {
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( Buffer.alloc( 0 ) );
	t.deepEqual( result, [] );
} );

test( 'frames with no valid frames returns empty array', ( t ) => {
	const buffer: Buffer = Buffer.from( [ 0x00, 0x00, 0x00, 0x00 ] );
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.deepEqual( result, [] );
} );

test( 'frames detects valid MPEG1 frame', ( t ) => {
	// MPEG1, bitrate index 5 (160 kbps), samplerate index 0 (44100 Hz), no padding
	const frame: Buffer = makeFrame( 5, 0, 0 );
	const len: number = frameLength( 5, 0, 0 );
	const buffer: Buffer = Buffer.concat( [ frame, Buffer.alloc( len - 4 ) ] );
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.is( result.length, 1 );
	t.is( result[ 0 ].offset, 0 );
	t.is( result[ 0 ].length, len );
	t.true( 25 < result[ 0 ].durationMs && result[ 0 ].durationMs < 27 );
} );

test( 'frames stops at invalid frame', ( t ) => {
	const frame1: Buffer = makeFrame( 5, 0, 0 );
	const len: number = frameLength( 5, 0, 0 );
	const gap: Buffer = Buffer.alloc( len - 4 );
	const frame2: Buffer = Buffer.from( [ 0x00, 0x00, 0x00, 0x00 ] );
	const buffer: Buffer = Buffer.concat( [ frame1, gap, frame2 ] );
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.is( result.length, 1 );
} );

test( 'frames ignores ID3v1 trailer', ( t ) => {
	const frame: Buffer = makeFrame( 5, 0, 0 );
	const len: number = frameLength( 5, 0, 0 );
	const buffer: Buffer = Buffer.concat( [ frame, Buffer.alloc( len - 4 ), Buffer.from( 'TAG' ) ] );
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.is( result.length, 1 );
} );

test( 'frames with truncated frame stops parsing', ( t ) => {
	const frame: Buffer = makeFrame( 5, 0, 0 );
	const buffer: Buffer = Buffer.concat( [ frame, Buffer.alloc( 100 ) ] ); // Too short
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.is( result.length, 0 );
} );

test( 'frames detects valid MPEG2.5 frame', ( t ) => {
	// MPEG2.5: versionBits = 0 → version = 3
	// Byte 1: 0xE3 = sync(111) + version(00) + layer(01) + protection(1)
	// Byte 2: bitrate index 5 (40 kbps for MPEG2.5) + samplerate index 0 (11025 Hz) + no padding
	const byte2: number = ( 5 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const header: Buffer = Buffer.from( [ 0xff, 0xe3, byte2, 0x00 ] );

	// MPEG2.5 frame length: floor(72 * 40 * 1000 / 11025) + 0 = 261
	const expectedLength: number = Math.floor( ( 72 * 40 * 1000 ) / 11025 );

	const buffer: Buffer = Buffer.concat( [ header, Buffer.alloc( expectedLength - 4 ) ] );
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.is( result.length, 1 );
	t.is( result[ 0 ].offset, 0 );
	t.is( result[ 0 ].length, expectedLength );
	t.true( 52 < result[ 0 ].durationMs && result[ 0 ].durationMs < 53 );
} );

test( 'frames with multiple valid frames', ( t ) => {
	const frame1: Buffer = makeFrame( 5, 0, 0 );
	const frame2: Buffer = makeFrame( 5, 0, 0 );
	const len: number = frameLength( 5, 0, 0 );
	const buffer: Buffer = Buffer.concat( [ frame1, Buffer.alloc( len - 4 ), frame2, Buffer.alloc( len - 4 ) ] );
	const result: Array<{ offset: number; length: number; durationMs: number }> = Mp3.frames( buffer );
	t.is( result.length, 2 );
} );

test( 'frames skips ID3v2 header and finds audio frames', ( t ) => {
	// Build a minimal ID3v2.3 header
	const id3Header: Buffer = Buffer.alloc( 10 );
	id3Header.write( 'ID3', 0, 'latin1' );
	id3Header[ 3 ] = 0x03; // version 2.3
	id3Header[ 4 ] = 0x00; // revision
	id3Header[ 5 ] = 0x00; // flags
	// Syncsafe size: 20 bytes of tag data
	const tagDataSize: number = 20;
	id3Header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	id3Header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	id3Header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	id3Header[ 9 ] = tagDataSize & 0x7f;

	// 20 bytes of fake tag data containing a false sync (0xFF 0xFE = UTF-16LE BOM)
	const tagData: Buffer = Buffer.alloc( tagDataSize );
	tagData[ 0 ] = 0xFF;
	tagData[ 1 ] = 0xFE;
	// Fill rest with zeros

	// Build a valid MPEG1 Layer III frame after the ID3v2 header
	// MPEG1, Layer III, 128 kbps (index 9), 44100 Hz (index 0), no padding
	const byte2: number = ( 9 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const frameHeader: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	const frameLen: number = Math.floor( ( 144 * 128 * 1000 ) / 44100 ); // 417 bytes
	const frame: Buffer = Buffer.concat( [ frameHeader, Buffer.alloc( frameLen - 4 ) ] );

	// Combine: ID3v2 header + tag data + audio frame
	const buffer: Buffer = Buffer.concat( [ id3Header, tagData, frame ] );

	const result = Mp3.frames( buffer );
	t.is( result.length, 1 );
	t.is( result[ 0 ].offset, 10 + tagDataSize ); // Frame starts after ID3v2
	t.is( result[ 0 ].length, frameLen );
} );

test( 'frames skips ID3v2 even when tag data contains MP3-like sync bytes', ( t ) => {
	const id3Header: Buffer = Buffer.alloc( 10 );
	id3Header.write( 'ID3', 0, 'latin1' );
	id3Header[ 3 ] = 0x03;
	id3Header[ 4 ] = 0x00;
	id3Header[ 5 ] = 0x00;
	const tagDataSize: number = 16;
	id3Header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	id3Header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	id3Header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	id3Header[ 9 ] = tagDataSize & 0x7f;

	// Tag data that looks exactly like an MP3 frame header
	const tagData: Buffer = Buffer.alloc( tagDataSize );
	tagData[ 0 ] = 0xFF;
	tagData[ 1 ] = 0xFB; // sync + MPEG1 + Layer III
	tagData[ 2 ] = 0x90; // bitrate index 9 (128kbps), samplerate index 0 (44100), no padding

	// Real audio frame after ID3v2
	const byte2: number = ( 9 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const frameHeader: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	const frameLen: number = Math.floor( ( 144 * 128 * 1000 ) / 44100 );
	const frame: Buffer = Buffer.concat( [ frameHeader, Buffer.alloc( frameLen - 4 ) ] );

	const buffer: Buffer = Buffer.concat( [ id3Header, tagData, frame ] );

	const result = Mp3.frames( buffer );
	t.is( result.length, 1 );
	t.is( result[ 0 ].offset, 10 + tagDataSize );
} );

test( 'frames skips ID3v2.4 header and finds audio frames', ( t ) => {
	const id3Header: Buffer = Buffer.alloc( 10 );
	id3Header.write( 'ID3', 0, 'latin1' );
	id3Header[ 3 ] = 0x04; // version 2.4
	id3Header[ 4 ] = 0x00;
	id3Header[ 5 ] = 0x00;
	const tagDataSize: number = 20;
	id3Header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	id3Header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	id3Header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	id3Header[ 9 ] = tagDataSize & 0x7f;

	const tagData: Buffer = Buffer.alloc( tagDataSize );

	const byte2: number = ( 9 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const frameHeader: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	const frameLen: number = Math.floor( ( 144 * 128 * 1000 ) / 44100 );
	const frame: Buffer = Buffer.concat( [ frameHeader, Buffer.alloc( frameLen - 4 ) ] );

	const buffer: Buffer = Buffer.concat( [ id3Header, tagData, frame ] );

	const result = Mp3.frames( buffer );
	t.is( result.length, 1 );
	t.is( result[ 0 ].offset, 10 + tagDataSize );
	t.is( result[ 0 ].length, frameLen );
} );

test( 'frames skips ID3v2.4 with footer flag before audio frames', ( t ) => {
	const id3Header: Buffer = Buffer.alloc( 10 );
	id3Header.write( 'ID3', 0, 'latin1' );
	id3Header[ 3 ] = 0x04; // version 2.4
	id3Header[ 4 ] = 0x00;
	id3Header[ 5 ] = 0x10; // footer flag
	const tagDataSize: number = 20;
	id3Header[ 6 ] = ( tagDataSize >>> 21 ) & 0x7f;
	id3Header[ 7 ] = ( tagDataSize >>> 14 ) & 0x7f;
	id3Header[ 8 ] = ( tagDataSize >>> 7 ) & 0x7f;
	id3Header[ 9 ] = tagDataSize & 0x7f;

	const tagData: Buffer = Buffer.alloc( tagDataSize );
	const footer: Buffer = Buffer.alloc( 10 ); // 10-byte footer

	const byte2: number = ( 9 << 4 ) | ( 0 << 2 ) | ( 0 << 1 );
	const frameHeader: Buffer = Buffer.from( [ 0xff, 0xfb, byte2, 0x00 ] );
	const frameLen: number = Math.floor( ( 144 * 128 * 1000 ) / 44100 );
	const frame: Buffer = Buffer.concat( [ frameHeader, Buffer.alloc( frameLen - 4 ) ] );

	const buffer: Buffer = Buffer.concat( [ id3Header, tagData, footer, frame ] );

	const result = Mp3.frames( buffer );
	t.is( result.length, 1 );
	t.is( result[ 0 ].offset, 10 + tagDataSize + 10 ); // header + tag + footer
	t.is( result[ 0 ].length, frameLen );
} );
