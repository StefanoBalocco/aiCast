import { createHash, randomBytes } from 'node:crypto';
export class Keys {
    static _instrumentalLiteral = 'instrumental';
    static defaultLanguage = 'en';
    static newId() {
        return randomBytes(16).toString('hex');
    }
    static themeKey(prompt) {
        let returnValue;
        if (!prompt?.trim()) {
            returnValue = Keys._instrumentalLiteral;
        }
        else {
            returnValue = createHash('md5').update(prompt.trim().toLowerCase(), 'utf8').digest('hex');
        }
        return returnValue;
    }
}
//# sourceMappingURL=keys.js.map