export declare class Failure extends Error {
    readonly category: string;
    constructor(category: string, detail?: string);
    static describe(error: unknown): string;
    private static _code;
}
export declare class Rejection extends Failure {
}
