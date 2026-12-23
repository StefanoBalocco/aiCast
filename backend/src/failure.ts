import type { Undefinedable } from './types.js';

/**
 * An error whose category is safe to log: a fixed text, or the explanation of
 * an audio server cleaned for one line. The optional detail (upstream text,
 * file content) stays in the message for the caller.
 */
export class Failure extends Error {
	public readonly category: string;

	public constructor( category: string, detail?: string ) {
		super( detail ? `${ category }: ${ detail }` : category );
		this.name = 'Failure';
		this.category = category;
	}

	/**
	 * Loggable description of any thrown value: the category of a Failure, or
	 * the class and code of every other error (e.g. "TypeError (ECONNREFUSED)").
	 */
	public static describe( error: unknown ): string {
		let returnValue: string = 'unknown error';
		if( error instanceof Failure ) {
			returnValue = error.category;
		} else if( error instanceof Error ) {
			const code: Undefinedable<string> = Failure._code( error ) ?? Failure._code( error.cause );
			returnValue = ( /^\w+$/.test( error.name ) ? error.name : 'Error' ) + ( code ? ` (${ code })` : '' );
		}
		return returnValue;
	}

	private static _code( value: unknown ): Undefinedable<string> {
		const code: unknown = ( value as Undefinedable<{ code?: unknown }> )?.code;
		return 'string' === typeof code && /^[A-Z][A-Z0-9_]*$/.test( code ) ? code : undefined;
	}
}

/** A failure that is an answer about the song itself. */
export class Rejection extends Failure {}
