import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const MAX_FILES = 5;
const TAIL_LIMITS = [512 * 1024, 2 * 1024 * 1024, 4 * 1024 * 1024];
const FILE_RE = /\.log(?:\.\d+)?$/;
const LINE_RE = /^\[([^\]]+)\]\s+\w+:\s+(\{.*\})\s*$/s;
const WINDOW_MAP = {five_hour: 'five_hour', seven_day: 'week'};
let promisified = false;

function ensure() {
    if (promisified)
        return;
    Gio._promisify(Gio.File.prototype, 'read_async', 'read_finish');
    Gio._promisify(Gio.File.prototype, 'enumerate_children_async', 'enumerate_children_finish');
    Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async', 'next_files_finish');
    Gio._promisify(Gio.FileEnumerator.prototype, 'close_async', 'close_finish');
    Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async', 'read_bytes_finish');
    Gio._promisify(Gio.InputStream.prototype, 'close_async', 'close_finish');
    promisified = true;
}

function timestampMs(text) {
    if (typeof text !== 'string')
        return NaN;
    return Date.parse(text);
}

export function parseClaudeLine(line) {
    const match = LINE_RE.exec(line.trim());
    if (!match)
        return null;
    let obj;
    try {
        obj = JSON.parse(match[2]);
    } catch {
        return null;
    }
    const payload = obj?.event?.payload ??
        (obj?.type === 'rate_limit_event' ? obj : null);
    if (!payload || payload.type !== 'rate_limit_event')
        return null;

    const unified = payload.rate_limit_info?.unifiedWindows;
    if (!unified || typeof unified !== 'object')
        return null;

    let seenAt = timestampMs(payload.written_at);
    if (!Number.isFinite(seenAt))
        seenAt = timestampMs(match[1]);
    if (!Number.isFinite(seenAt))
        return null;

    const windows = {};
    for (const [src, key] of Object.entries(WINDOW_MAP)) {
        const w = unified[src];
        if (!w || typeof w.utilization !== 'number' || !Number.isFinite(w.utilization))
            continue;
        const resetsAt = Number.isFinite(Number(w.resetsAt)) ? Number(w.resetsAt) : 0;
        windows[key] = {
            percent: w.utilization * 100,
            resetsAt,
            seenAt,
        };
    }
    if (Object.keys(windows).length === 0)
        return null;
    return {windows, seenAt};
}

export function mergeClaude(a, b) {
    const windows = {...(a?.windows ?? {})};
    for (const [key, win] of Object.entries(b?.windows ?? {})) {
        const prev = windows[key];
        if (!prev || win.seenAt >= prev.seenAt)
            windows[key] = {...win};
    }
    return {windows};
}

export function parseClaudeLog(text, {truncated = false} = {}) {
    const lines = text.split('\n');
    if (truncated)
        lines.shift();
    let result = {windows: {}};
    for (const line of lines) {
        if (!line.includes('rate_limit_event'))
            continue;
        const parsed = parseClaudeLine(line);
        if (parsed)
            result = mergeClaude(result, parsed);
    }
    return result;
}

export function lastSeenOf(windows) {
    let max = null;
    for (const win of Object.values(windows ?? {})) {
        if (typeof win.seenAt === 'number' && (max === null || win.seenAt > max))
            max = win.seenAt;
    }
    return max;
}

async function readTail(path, size, limit, cancellable) {
    if (size <= 0)
        return '';
    const file = Gio.File.new_for_path(path);
    const stream = await file.read_async(GLib.PRIORITY_DEFAULT, cancellable);
    try {
        const start = Math.max(0, size - limit);
        if (start > 0)
            stream.seek(start, GLib.SeekType.SET, cancellable);

        const chunks = [];
        let total = 0;
        while (total < limit) {
            const count = Math.min(256 * 1024, limit - total);
            const bytes = await stream.read_bytes_async(count, GLib.PRIORITY_DEFAULT, cancellable);
            const n = bytes.get_size();
            if (n === 0)
                break;
            chunks.push(Uint8Array.from(bytes.get_data()));
            total += n;
        }
        const out = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
            out.set(chunk, offset);
            offset += chunk.length;
        }
        return new TextDecoder('utf-8').decode(out);
    } finally {
        try {
            await stream.close_async(GLib.PRIORITY_DEFAULT, null);
        } catch {
            // akış zaten kapanmış olabilir
        }
    }
}

export class ClaudeSource {
    constructor({logDir, onUpdate}) {
        ensure();
        this._logDir = logDir;
        this._onUpdate = onUpdate;
        this._state = {status: 'idle', windows: {}, lastSeen: null};
        this._windows = {};
        this._cache = new Map();
        this._cancellable = null;
        this._gen = 0;
        this._destroyed = false;
    }

    get state() {
        return this._state;
    }

    _setState(status) {
        this._state = {
            status,
            windows: {...this._windows},
            lastSeen: lastSeenOf(this._windows),
        };
        this._onUpdate?.();
    }

    scan() {
        if (this._destroyed)
            return;
        this._cancellable?.cancel();
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const gen = ++this._gen;
        if (Object.keys(this._windows).length === 0)
            this._setState('loading');

        this._run(cancellable, gen).catch(e => {
            if (this._destroyed || gen !== this._gen || cancellable.is_cancelled())
                return;
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            this._setState(Object.keys(this._windows).length ? 'ok' : 'empty');
        });
    }

    cancel() {
        this._cancellable?.cancel();
        if (this._destroyed)
            return;
        if (this._state.status === 'loading')
            this._setState(Object.keys(this._windows).length ? 'ok' : 'empty');
    }

    async _run(cancellable, gen) {
        const dir = Gio.File.new_for_path(this._logDir);
        let enumerator;
        try {
            enumerator = await dir.enumerate_children_async(
                'standard::name,standard::type,standard::size,time::modified',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable);
        } catch (e) {
            if (cancellable.is_cancelled())
                throw e;
            if (!this._destroyed && gen === this._gen)
                this._setState(Object.keys(this._windows).length ? 'ok' : 'empty');
            return;
        }

        const files = [];
        try {
            while (true) {
                const infos = await enumerator.next_files_async(100, GLib.PRIORITY_DEFAULT, cancellable);
                if (!infos || infos.length === 0)
                    break;
                for (const info of infos) {
                    const name = info.get_name();
                    if (info.get_file_type() !== Gio.FileType.REGULAR || !FILE_RE.test(name))
                        continue;
                    files.push({
                        path: GLib.build_filenamev([this._logDir, name]),
                        size: info.get_size(),
                        mtime: info.get_attribute_uint64('time::modified'),
                    });
                }
            }
        } finally {
            try {
                await enumerator.close_async(GLib.PRIORITY_DEFAULT, null);
            } catch {
                // kapatma hatası önemsiz
            }
        }

        files.sort((a, b) => b.mtime - a.mtime);
        const selected = files.slice(0, MAX_FILES);
        let incoming = {windows: {}};

        for (const limit of TAIL_LIMITS) {
            for (const f of selected) {
                if (cancellable.is_cancelled())
                    return;
                const cached = this._cache.get(f.path);
                const unchanged = cached &&
                    cached.size === f.size && cached.mtime === f.mtime;
                if (unchanged && cached.readOffset >= limit)
                    continue;

                let text;
                try {
                    text = await readTail(f.path, f.size, limit, cancellable);
                } catch (e) {
                    if (cancellable.is_cancelled())
                        throw e;
                    continue;
                }
                const readOffset = f.size <= limit ? Number.MAX_SAFE_INTEGER : limit;
                this._cache.set(f.path, {size: f.size, mtime: f.mtime, readOffset});
                const parsed = parseClaudeLog(text, {truncated: f.size > limit});
                incoming = mergeClaude(incoming, parsed);
            }
            if (Object.keys(incoming.windows).length > 0 ||
                Object.keys(this._windows).length > 0)
                break;
        }

        const merged = mergeClaude({windows: this._windows}, incoming);
        this._windows = merged.windows;
        if (this._destroyed || gen !== this._gen || cancellable.is_cancelled())
            return;
        this._setState(Object.keys(this._windows).length > 0 ? 'ok' : 'empty');
    }

    destroy() {
        this._destroyed = true;
        this._gen++;
        this._cancellable?.cancel();
        this._cancellable = null;
        this._cache.clear();
        this._windows = {};
        this._state = {status: 'idle', windows: {}, lastSeen: null};
        this._onUpdate = null;
    }
}
