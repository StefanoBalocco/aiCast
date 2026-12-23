import { Failure } from './failure.js';
import type { Undefinedable } from './types.js';

export interface MultipartPart {
	headers: Record<string, string>;
	data: Buffer;
}

export class MultipartParser {
	public static parseMixed( body: Buffer, contentType: string ): MultipartPart[] {
		const boundary: Undefinedable<string> = contentType.match( /boundary="?([^";]+)"?/ )?.[ 1 ];
		if( !boundary ) {
			throw new Failure( 'No boundary found in content-type' );
		}

		const returnValue: MultipartPart[] = [];
		const delimiter: Buffer = Buffer.from( `--${ boundary }` );
		let start: number = body.indexOf( delimiter );
		let end: number = -1 === start ? -1 : body.indexOf( delimiter, start + delimiter.length );
		// A part lies between two delimiters
		while( -1 !== end ) {
			const part: Buffer = body.subarray( start + delimiter.length, end );
			const headerEnd: number = part.indexOf( '\r\n\r\n' );
			if( -1 !== headerEnd ) {
				const data: Buffer = part.subarray( headerEnd + 4 );
				returnValue.push( {
					headers: MultipartParser._parseHeaders( part.subarray( 0, headerEnd ) ),
					data: data.subarray( 0, data.length - ( '\r\n' === data.toString( 'latin1', data.length - 2 ) ? 2 : 0 ) )
				} );
			}
			start = end;
			end = body.indexOf( delimiter, start + delimiter.length );
		}

		return returnValue;
	}

	private static _parseHeaders( headers: Buffer ): Record<string, string> {
		return Object.fromEntries( headers.toString( 'utf8' ).split( '\r\n' )
			.filter( ( line: string ): boolean => line.includes( ':' ) )
			.map( ( line: string ): [ string, string ] => {
				const colon: number = line.indexOf( ':' );
				return [ line.substring( 0, colon ).trim().toLowerCase(), line.substring( colon + 1 ).trim() ];
			} ) );
	}
}
