import { createHash, createHmac } from 'node:crypto';
export class Keys {
    static _instrumentalLiteral = 'instrumental';
    static bandKey(prompt, language) {
        return createHmac('md5', language.trim().toLowerCase()).update(prompt.trim().toLowerCase(), 'utf8').digest('hex');
    }
    static themeKey(prompt) {
        let returnValue;
        if (undefined === prompt || !prompt.trim()) {
            returnValue = Keys._instrumentalLiteral;
        }
        else {
            returnValue = createHash('md5').update(prompt.trim().toLowerCase(), 'utf8').digest('hex');
        }
        return returnValue;
    }
}
//# sourceMappingURL=keys.js.map