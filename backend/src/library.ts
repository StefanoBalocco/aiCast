import { promises as fs } from 'node:fs';

export class Library {
	private _directory: string;

	public constructor( directory: string ) {
		this._directory = directory;
	}

	public static fileStem( bKey: string, tKey: string, index: number ): string {
		return bKey + '_' + tKey + '_' + String( index ).padStart( 5, '0' );
	}

	public pathFor( bKey: string, tKey: string, index: number, extension: string ): string {
		return this._directory + '/' + Library.fileStem( bKey, tKey, index ) + '.' + extension;
	}

	public async has( bKey: string, tKey: string, index: number, extension: 'mp3' | 'txt' ): Promise<boolean> {
		return fs.access( this.pathFor( bKey, tKey, index, extension ) ).then( (): boolean => true, (): boolean => false );
	}

	/** How many songs of one theme follow the last one played; none when the directory cannot be read. */
	public async countReady( bKey: string, tKey: string, lastPlayed: number ): Promise<number> {
		const prefix: string = bKey + '_' + tKey + '_';
		const suffix: RegExp = /^[0-9]{5}\.mp3$/;
		const files: string[] = await fs.readdir( this._directory ).catch( (): string[] => [] );
		return files.filter( ( file: string ): boolean => file.startsWith( prefix ) && suffix.test( file.slice( prefix.length ) ) && parseInt( file.slice( prefix.length ), 10 ) > lastPlayed ).length;
	}
}
