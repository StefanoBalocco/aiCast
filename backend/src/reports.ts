/** The reports with the given one in place of the one of the same identity. */
export class Reports {
	public static with<T>( reports: T[], report: T, identity: ( entry: T ) => string ): T[] {
		return [ ...reports.filter( ( entry: T ): boolean => identity( entry ) !== identity( report ) ), report ];
	}
}
