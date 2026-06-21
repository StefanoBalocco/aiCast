

export interface Mp3Frame {
	offset: number;
	length: number;
	durationMs: number;
}

const bitrateTable: Record<number, number[]> = {
	1: [ 0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320 ],
	2: [ 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 ],
	3: [ 0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160 ]
};

const samplerateTable: Record<number, number[]> = {
	0: [ 11025, 12000, 8000 ],
	1: [ 44100, 48000, 32000 ],
	2: [ 22050, 24000, 16000 ]
};

export class Mp3 {
	public static audioDataOffset( data: Buffer ): number {
		let returnValue: number = 0;

		if( 10 <= data.length && 0x49 === data[ 0 ] && 0x44 === data[ 1 ] && 0x33 === data[ 2 ] ) {
			const majorVersion: number = data[ 3 ];
			if( 2 === majorVersion || 3 === majorVersion || 4 === majorVersion ) {
				if( 0 === ( data[ 6 ] & 0x80 ) && 0 === ( data[ 7 ] & 0x80 ) && 0 === ( data[ 8 ] & 0x80 ) && 0 === ( data[ 9 ] & 0x80 ) ) {
					const size: number = ( ( data[ 6 ] & 0x7f ) << 21 ) | ( ( data[ 7 ] & 0x7f ) << 14 ) | ( ( data[ 8 ] & 0x7f ) << 7 ) | ( data[ 9 ] & 0x7f );
					returnValue = 10 + size;
					if( 4 === majorVersion && 0x10 === ( data[ 5 ] & 0x10 ) ) {
						returnValue += 10;
					}
				}
			}
		}

		return returnValue;
	}

	public static frames( data: Buffer ): Mp3Frame[] {
		let returnValue: Mp3Frame[] = [];

		// Skip a leading ID3v2 tag so its payload is never mistaken for frames.
		let offset: number = Mp3.audioDataOffset( data );
		while( offset + 4 <= data.length ) {
			// Check for frame sync
			if( ( 0xff === data[ offset ] ) && ( ( 0xe0 & data[ offset + 1 ] ) === 0xe0 ) ) {
				// Extract version bits: ( data[ offset + 1 ] >> 3 ) & 3
				const versionBits: number = ( data[ offset + 1 ] >> 3 ) & 3;
				let version: number = 0;
				let validVersion: boolean = false;
				if( 3 === versionBits ) {
					version = 1; // MPEG1
					validVersion = true;
				} else if( 2 === versionBits ) {
					version = 2; // MPEG2
					validVersion = true;
				} else if( 0 === versionBits ) {
					version = 3; // MPEG2.5
					validVersion = true;
				}

				if( validVersion ) {
					// Extract layer bits: ( data[ offset + 1 ] >> 1 ) & 3
					const layerBits: number = ( data[ offset + 1 ] >> 1 ) & 3;
					if( 1 === layerBits ) {
						// Extract bitrate index
						const bitrateIndex: number = ( data[ offset + 2 ] >> 4 ) & 15;
						if( 0 !== bitrateIndex ) {
							// Extract samplerate index
							const samplerateIndex: number = ( data[ offset + 2 ] >> 2 ) & 3;

							// Extract padding bit
							const padding: number = ( data[ offset + 2 ] >> 1 ) & 1;

							// Get bitrate and samplerate
							const bitrateKbps: number = bitrateTable[ version ][ bitrateIndex ];
							const samplerate: number = samplerateTable[ 1 === version ? 1 : ( 3 === version ? 0 : 2 ) ][ samplerateIndex ];

							if( bitrateKbps && samplerate ) {
								// Calculate frame length and duration
								let coefficient: number = 144;
								let samples: number = 1152;
								if( 1 !== version ) {
									coefficient = 72;
									samples = 576;
								}

								const frameLength: number = Math.floor( ( coefficient * bitrateKbps * 1000 ) / samplerate ) + padding;
								const durationMs: number = ( samples * 1000 ) / samplerate;

								// Check if frame is complete
								if( offset + frameLength <= data.length ) {
									returnValue.push( {
										offset: offset,
										length: frameLength,
										durationMs: durationMs
									} );
									offset += frameLength;
								} else {
									offset = data.length;
								}
							} else {
								offset++;
							}
						} else {
							offset++;
						}
					} else {
						offset++;
					}
				} else {
					offset++;
				}
			} else {
				offset++;
			}
		}

		return returnValue;
	}
}
