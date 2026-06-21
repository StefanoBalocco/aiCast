import test from 'ava';
import { AudioEncoding } from '#dist/encode.js';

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

test( 'sniff detects MP3 preceded by ID3v2 tag', ( t ) => {
	// ID3v2.3 header: "ID3" + version 03 00 + flags 00 + synchsafe size
	// Synchsafe size 64 = 0x00 0x00 0x00 0x40 → tag total = 10 + 64 = 74
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x40 ] );
	const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
	// Valid MPEG1 Layer III frame at offset 74
	const frame: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00 ] );
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, frame ] );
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
	const frame: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00 ] );
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, frame ] );
	t.is( AudioEncoding.sniff( combined ), 'mp3' );
} );

test( 'sniff detects MP3 preceded by ID3v2.4 tag with footer flag', ( t ) => {
	// ID3v2.4 header: "ID3" + version 04 00 + flags 0x10 (footer) + synchsafe size 64
	// Total tag: 10 (header) + 64 (data) + 10 (footer) = 84
	const id3Header: Buffer = Buffer.from( [ 0x49, 0x44, 0x33, 0x04, 0x00, 0x10, 0x00, 0x00, 0x00, 0x40 ] );
	const tagPayload: Buffer = Buffer.alloc( 64, 0x00 );
	const footer: Buffer = Buffer.alloc( 10, 0x00 );
	// Valid MPEG1 Layer III frame at offset 84
	const frame: Buffer = Buffer.from( [ 0xff, 0xfb, 0x90, 0x00 ] );
	const combined: Buffer = Buffer.concat( [ id3Header, tagPayload, footer, frame ] );
	t.is( AudioEncoding.sniff( combined ), 'mp3' );
} );

