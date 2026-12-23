export class Log {
	private static _textLength: number = 300;

	/** A text from outside, on one line and of bounded length. */
	public static clean( text: string ): string {
		return text.replace( /[\s\p{Cc}]+/gu, ' ' ).trim().slice( 0, Log._textLength );
	}

	public static line( tag: string, message: string ): void {
		console.log( `[${ new Date().toISOString() }] [${ tag }] ${ message }` );
	}
}
