import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import {lookupKey} from './secret.js';

const USAGE_URL = 'https://opencode.ai/inference/go/v1/usage';
const MIN_INTERVAL_MS = 60 * 1000;
const WINDOW_MAP = {rolling: 'five_hour', weekly: 'week', monthly: 'month'};
let promisified = false;

function ensure() {
    if (promisified)
        return;
    Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish');
    promisified = true;
}

function errorDetail(text) {
    try {
        const obj = JSON.parse(text);
        if (typeof obj?.error?.message === 'string')
            return obj.error.message;
        if (typeof obj?.message === 'string')
            return obj.message;
    } catch {
        // gövde JSON değil
    }
    return null;
}

export function parseOpenCodeResponse(status, text) {
    if (status === 401)
        return {ok: false, error: 'auth', detail: null, windows: {}};
    if (status === 403)
        return {ok: false, error: 'sub', detail: errorDetail(text), windows: {}};
    if (status !== 200)
        return {ok: false, error: 'http', detail: String(status), windows: {}};

    let obj;
    try {
        obj = JSON.parse(text);
    } catch {
        return {ok: false, error: 'badjson', detail: null, windows: {}};
    }
    const usage = obj?.usage;
    if (!usage || typeof usage !== 'object' || Array.isArray(usage))
        return {ok: false, error: 'badjson', detail: null, windows: {}};

    const windows = {};
    for (const [src, key] of Object.entries(WINDOW_MAP)) {
        const w = usage[src];
        if (!w || typeof w !== 'object')
            continue;
        if (typeof w.percent !== 'number' || !Number.isFinite(w.percent))
            continue;
        const ms = typeof w.resetsAt === 'string' ? Date.parse(w.resetsAt) : NaN;
        if (!Number.isFinite(ms))
            continue;
        windows[key] = {
            percent: w.percent,
            resetsAt: Math.floor(ms / 1000),
        };
    }
    if (Object.keys(windows).length === 0)
        return {ok: false, error: 'badjson', detail: null, windows: {}};
    return {ok: true, error: null, detail: null, windows};
}

export class OpenCodeSource {
    constructor({onUpdate}) {
        ensure();
        this._onUpdate = onUpdate;
        this._state = {status: 'idle', windows: {}, error: null, detail: null};
        this._cancellable = null;
        this._session = null;
        this._lastRequest = 0;
        this._busy = false;
        this._gen = 0;
        this._destroyed = false;
    }

    get state() {
        return this._state;
    }

    _setState(partial) {
        this._state = {...this._state, ...partial};
        this._onUpdate?.();
    }

    refresh({force = false} = {}) {
        if (this._destroyed)
            return;
        if (this._busy && !force)
            return;
        if (this._busy)
            this._cancellable?.cancel();

        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const gen = ++this._gen;
        this._busy = true;

        this._run(cancellable, gen, force).catch(() => {
            // hatalar _run içinde duruma çevriliyor
        }).finally(() => {
            if (gen === this._gen) {
                this._busy = false;
                this._cancellable = null;
            }
        });
    }

    async _run(cancellable, gen, force) {
        let key;
        try {
            key = await lookupKey(cancellable);
        } catch (e) {
            if (cancellable.is_cancelled() || this._destroyed || gen !== this._gen)
                return;
            this._setState({status: 'error', error: 'nokey', detail: null, windows: {}});
            return;
        }
        if (cancellable.is_cancelled() || this._destroyed || gen !== this._gen)
            return;
        if (!key) {
            this._setState({status: 'error', error: 'nokey', detail: null, windows: {}});
            return;
        }

        const now = Date.now();
        if (!force && now - this._lastRequest < MIN_INTERVAL_MS)
            return;
        this._lastRequest = now;

        if (!this._session) {
            this._session = new Soup.Session();
            this._session.timeout = 15;
        }
        if (Object.keys(this._state.windows ?? {}).length === 0)
            this._setState({status: 'loading', error: null, detail: null, windows: {}});

        let bytes;
        try {
            const message = Soup.Message.new('GET', USAGE_URL);
            message.request_headers.append('Authorization', `Bearer ${key}`);
            message.request_headers.append('Accept', 'application/json');
            bytes = await this._session.send_and_read_async(message,
                GLib.PRIORITY_DEFAULT, cancellable);
            if (cancellable.is_cancelled() || this._destroyed || gen !== this._gen)
                return;
            const text = new TextDecoder('utf-8').decode(bytes.get_data());
            const result = parseOpenCodeResponse(message.get_status(), text);
            if (result.ok) {
                this._setState({
                    status: 'ok', error: null, detail: null, windows: result.windows,
                });
            } else {
                this._setState({
                    status: 'error', error: result.error, detail: result.detail, windows: {},
                });
            }
        } catch (e) {
            if (cancellable.is_cancelled() || this._destroyed || gen !== this._gen)
                return;
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            this._setState({status: 'error', error: 'offline', detail: null, windows: {}});
        }
    }

    cancel() {
        this._cancellable?.cancel();
    }

    destroy() {
        this._destroyed = true;
        this._gen++;
        this._cancellable?.cancel();
        this._cancellable = null;
        try {
            this._session?.abort();
        } catch {
            // oturum zaten kapanmış olabilir
        }
        this._session = null;
        this._busy = false;
        this._state = {status: 'idle', windows: {}, error: null, detail: null};
        this._onUpdate = null;
    }
}
