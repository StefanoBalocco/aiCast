import { Log } from './log.js';
export class LlmClient {
    static system = 'You act as an expert songwriter and creative consultant. Your goal is to craft vigorous, clear prose, using the active voice and concrete, specific language to create evocative names and lyrics. You must omit needless words and ensure that the most emphatic words fall at the end of your lines to leave a lasting impression. Avoid vague generalities and filler; focus on imagery that connects a listener to the music. You will never include greetings, introductions, or closing remarks in your responses, as your output must consist solely of the requested information formatted exactly as specified.';
    _config;
    _fetch;
    constructor(config, fetchImpl) {
        this._config = config;
        this._fetch = fetchImpl;
    }
    static songFromResponse(raw, withLyrics) {
        let returnValue = { title: '', lyrics: undefined };
        const lines = raw.split('\n');
        let titleIndex = -1;
        const cL1 = lines.length;
        for (let iL1 = 0; iL1 < cL1; iL1++) {
            const line = lines[iL1];
            const match = line.match(/^\s*TITLE:\s*(.+?)\s*$/i);
            if (null !== match) {
                titleIndex = iL1;
                let title = match[1];
                if (('"' === title[0] && '"' === title[title.length - 1]) || ("'" === title[0] && "'" === title[title.length - 1])) {
                    title = title.slice(1, -1);
                }
                returnValue.title = title;
            }
        }
        if (-1 !== titleIndex) {
            if (withLyrics) {
                const lyricLines = lines.slice(titleIndex + 1);
                const lyrics = lyricLines.join('\n').trim();
                if ('' !== lyrics) {
                    returnValue.lyrics = lyrics;
                }
                else {
                    throw new Error('No lyrics body found in response');
                }
            }
        }
        else {
            throw new Error('No TITLE line found in response');
        }
        return returnValue;
    }
    static nameFromResponse(raw) {
        let returnValue = '';
        const trimmed = raw.trim();
        if ('' !== trimmed) {
            const lines = trimmed.split('\n');
            const cL1 = lines.length;
            for (let iL1 = 0; iL1 < cL1; iL1++) {
                const line = lines[iL1];
                const stripped = line.trim();
                if ('' !== stripped) {
                    returnValue = stripped;
                }
            }
            if (!returnValue) {
                throw new Error('No non-empty line found');
            }
        }
        else {
            throw new Error('Empty response');
        }
        return returnValue;
    }
    async bandName(prompt, language) {
        const user = `Provide a single fictional band name; answer with the name only, using no quotes and no explanation. The musical style is ${prompt}. The language, as an ISO 639-1 code, is "${language}".`;
        const raw = await this._chat(LlmClient.system, user);
        return LlmClient.nameFromResponse(raw);
    }
    async song(prompt, language, theme, durationSeconds) {
        let user = `Provide a song title for an instrumental music track ${durationSeconds} seconds long; write "TITLE: " followed by the title on the first line, ensuring that no conversational filler or additional words accompany it. The musical style is "${prompt}". The language, as an ISO 639-1 code, is "${language}".`;
        if (theme) {
            user = `Provide a song title and lyrics for a music track ${durationSeconds} seconds long; write "TITLE: " followed by the title on the first line, then a blank line, then the lyrics structured clearly with markers such as [verse], [chorus], and [bridge]. The musical style is "${prompt}". The subject is "${theme}". The language, as an ISO 639-1 code, is "${language}".`;
        }
        const raw = await this._chat(LlmClient.system, user);
        return LlmClient.songFromResponse(raw, undefined !== theme);
    }
    async _chat(system, user) {
        let returnValue = '';
        const url = this._config.url + '/chat/completions';
        const temperature = this._config.temperature ?? 0.75;
        const payload = {
            model: this._config.model,
            messages: [
                { role: 'system', content: system },
                { role: 'user', content: user }
            ],
            temperature,
            reasoning_effort: this._config.reasoningEffort
        };
        const headers = {
            'Content-Type': 'application/json'
        };
        if ('' !== this._config.apiKey) {
            headers['Authorization'] = `Bearer ${this._config.apiKey}`;
        }
        const reasoningEffortLog = undefined !== this._config.reasoningEffort ? ` reasoningEffort=${this._config.reasoningEffort}` : '';
        Log.line('llm', `request POST ${url} model=${this._config.model} temperature=${temperature}${reasoningEffortLog}`);
        const response = await this._fetch(url, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(payload)
        });
        if (response.ok) {
            const data = await response.json();
            const typedData = data;
            if (typedData.choices && typedData.choices[0] && typedData.choices[0].message && typedData.choices[0].message.content) {
                returnValue = typedData.choices[0].message.content;
                const snippet = returnValue.replace(/\s+/g, ' ').substring(0, 80);
                Log.line('llm', `response ${response.status}, ${returnValue.length} chars: ${snippet}`);
            }
            else {
                Log.line('llm', `response ${response.status}, missing choices[0].message.content`);
                throw new Error('Invalid LLM response: missing choices[0].message.content');
            }
        }
        else {
            const body = await response.text();
            Log.line('llm', `response ${response.status}: ${body.substring(0, 100)}`);
            throw new Error(`LLM API error: ${response.status} ${body.substring(0, 100)}`);
        }
        return returnValue;
    }
}
//# sourceMappingURL=llm.js.map