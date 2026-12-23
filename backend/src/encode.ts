import CodecParser from 'codec-parser';
import type { CodecFrame } from 'codec-parser';

export type AudioFormat = 'mp3' | 'wav' | 'unknown';

export class AudioEncoding {
	public static sniff( data: Buffer ): AudioFormat {
		let returnValue: AudioFormat = 'unknown';

		if( data.length >= 4 ) {
			// Check for MP3: 0xFF 0xFB (or 0xFF 0xFA, 0xFF 0xFE, 0xFF 0xFF)
			if( 0xff === data[ 0 ] && ( 0xe0 & data[ 1 ] ) === 0xe0 ) {
				returnValue = 'mp3';
			}
			// Check for WAV: RIFF ... WAVE
			else if( 'RIFF' === data.toString( 'latin1', 0, 4 ) && data.length >= 12 && 'WAVE' === data.toString( 'latin1', 8, 12 ) ) {
				returnValue = 'wav';
			}
			// Check for ID3v2-prefixed MP3: let codec-parser skip the tag during
			// sync and require at least one complete MPEG frame.
			else if( 0x49 === data[ 0 ] && 0x44 === data[ 1 ] && 0x33 === data[ 2 ] ) {
				const parser: CodecParser<CodecFrame> = new CodecParser<CodecFrame>( 'audio/mpeg', { enableFrameCRC32: false } );
				if( 0 < parser.parseAll( data ).length ) {
					returnValue = 'mp3';
				}
			}
			// Check for Ogg
			else if( 'OggS' === data.toString( 'latin1', 0, 4 ) ) {
				// unknown — already the default
			}
		}

		return returnValue;
	}
}
