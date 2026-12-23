export class Log {
    static _textLength = 300;
    static clean(text) {
        return text.replace(/[\s\p{Cc}]+/gu, ' ').trim().slice(0, Log._textLength);
    }
    static line(tag, message) {
        console.log(`[${new Date().toISOString()}] [${tag}] ${message}`);
    }
}
//# sourceMappingURL=log.js.map