export class Log {
	public static line( tag: string, message: string ): void {
		console.log( `[${ new Date().toISOString() }] [${ tag }] ${ message }` );
	}
}
