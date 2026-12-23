export class TextServices {
    static types = ['openai', 'anthropic'];
    static standardLevels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    static levelPattern = /^[A-Za-z0-9_-]{1,32}$/;
    static baseUrl(service) {
        return service.url.trim().replace(/\/+$/, '');
    }
    static usable(text) {
        const chosen = text.services.findIndex((service) => service.id === text.active);
        return [...text.services.slice(chosen), ...text.services.slice(0, chosen)].find((service) => service.enabled && '' !== TextServices.baseUrl(service) && '' !== service.model.trim());
    }
}
//# sourceMappingURL=services.js.map