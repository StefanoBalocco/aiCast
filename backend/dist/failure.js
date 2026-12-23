export class Failure extends Error {
    category;
    constructor(category, detail) {
        super(detail ? `${category}: ${detail}` : category);
        this.name = 'Failure';
        this.category = category;
    }
    static describe(error) {
        let returnValue = 'unknown error';
        if (error instanceof Failure) {
            returnValue = error.category;
        }
        else if (error instanceof Error) {
            const code = Failure._code(error) ?? Failure._code(error.cause);
            returnValue = (/^\w+$/.test(error.name) ? error.name : 'Error') + (code ? ` (${code})` : '');
        }
        return returnValue;
    }
    static _code(value) {
        const code = value?.code;
        return 'string' === typeof code && /^[A-Z][A-Z0-9_]*$/.test(code) ? code : undefined;
    }
}
export class Rejection extends Failure {
}
//# sourceMappingURL=failure.js.map