import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.File.prototype, 'read_async');
Gio._promisify(Gio.File.prototype, 'enumerate_children_async');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.InputStream.prototype, 'close_async');

const MAX_FILES = 12;
const CHUNK_SIZE = 256 * 1024;
// The end of each file is read first, more of it only when no value was found.
const TAIL_SIZES = [512 * 1024, 2 * 1024 * 1024, 4 * 1024 * 1024];

export function mergeWindows(a, b) {
    const windows = {...a};
    for (const [key, win] of Object.entries(b ?? {})) {
        if (!windows[key] || win.seenAt >= windows[key].seenAt)
            windows[key] = win;
    }
    return windows;
}

export function parseLog(text, {marker, parseLine, truncated = false}) {
    const lines = text.split('\n');
    if (truncated)
        lines.shift();

    let windows = {};
    for (const line of lines) {
        if (!line.includes(marker))
            continue;
        try {
            windows = mergeWindows(windows, parseLine(line));
        } catch (e) {
            // The last line may still be in the middle of being written.
            if (!(e instanceof SyntaxError))
                throw e;
        }
    }
    return windows;
}

async function readTail(file, size, limit, cancellable) {
    const stream = await file.read_async(GLib.PRIORITY_DEFAULT, cancellable);
    try {
        stream.seek(Math.max(0, size - limit), GLib.SeekType.SET, cancellable);
        const data = new Uint8Array(Math.min(size, limit));
        let length = 0;
        while (length < data.length) {
            const bytes = await stream.read_bytes_async(
                Math.min(CHUNK_SIZE, data.length - length), GLib.PRIORITY_DEFAULT, cancellable);
            if (bytes.get_size() === 0)
                break;
            data.set(bytes.toArray(), length);
            length += bytes.get_size();
        }
        return new TextDecoder().decode(data.subarray(0, length));
    } finally {
        stream.close_async(GLib.PRIORITY_DEFAULT, null).catch(logError);
    }
}

/** Finds the newest limits in the log files that another program writes. */
export class LogSource {
    /**
     * @param {object} params
     * @param {string} params.dir - directory of the logs
     * @param {number} [params.depth] - levels of date-named directories above the files
     * @param {RegExp} params.fileRe - names of the log files
     * @param {string} params.marker - text that every interesting line contains
     * @param {Function} params.parseLine - returns the windows in one line, or null
     * @param {Function} params.onUpdate - called when `state` changed
     */
    constructor({dir, depth = 0, fileRe, marker, parseLine, onUpdate}) {
        this._dir = Gio.File.new_for_path(dir);
        this._depth = depth;
        this._fileRe = fileRe;
        this._parser = {marker, parseLine};
        this._onUpdate = onUpdate;
        this._windows = {};
        this._seen = new Map();
        this._cancellable = new Gio.Cancellable();
        this._busy = false;
        this.state = {status: 'loading', windows: {}};
    }

    refresh() {
        if (this._busy)
            return;
        this._busy = true;
        this._scan(this._cancellable).catch(e => {
            if (!this._cancellable.is_cancelled())
                logError(e, 'AI Coding Limits: could not read the logs');
        }).finally(() => {
            this._busy = false;
            if (this._cancellable.is_cancelled())
                return;
            const status = Object.keys(this._windows).length ? 'ok' : 'empty';
            this.state = {status, windows: this._windows};
            this._onUpdate();
        });
    }

    async _scan(cancellable) {
        const files = await this._list(this._dir, this._depth, cancellable);
        files.sort((a, b) => b.mtime - a.mtime);

        for (const limit of TAIL_SIZES) {
            for (const {file, size, mtime} of files.slice(0, MAX_FILES)) {
                const path = file.get_path();
                const seen = this._seen.get(path);
                if (seen?.size === size && seen.mtime === mtime &&
                    seen.limit >= Math.min(size, limit))
                    continue;

                let text;
                try {
                    text = await readTail(file, size, limit, cancellable);
                } catch (e) {
                    if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                        continue; // rotated away since it was listed
                    throw e;
                }
                this._windows = mergeWindows(this._windows,
                    parseLog(text, {...this._parser, truncated: size > limit}));
                this._seen.set(path, {size, mtime, limit});
            }
            if (Object.keys(this._windows).length)
                return;
        }
    }

    // shortcut: with depth > 0 only the newest dated directories are looked at,
    // so an old session that is continued today is missed until a new one starts.
    async _list(dir, depth, cancellable) {
        let enumerator;
        try {
            enumerator = await dir.enumerate_children_async(
                'standard::name,standard::type,standard::size,time::modified',
                Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable);
        } catch (e) {
            if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                return []; // the program is not installed or was never used
            throw e;
        }

        const infos = [];
        let batch;
        do {
            batch = await enumerator.next_files_async(100, GLib.PRIORITY_DEFAULT, cancellable);
            infos.push(...batch);
        } while (batch.length);

        if (depth === 0) {
            return infos
                .filter(info => info.get_file_type() === Gio.FileType.REGULAR &&
                    this._fileRe.test(info.get_name()))
                .map(info => ({
                    file: dir.get_child(info.get_name()),
                    size: info.get_size(),
                    mtime: info.get_attribute_uint64('time::modified'),
                }));
        }

        const names = infos
            .filter(info => info.get_file_type() === Gio.FileType.DIRECTORY)
            .map(info => info.get_name())
            .sort()
            .reverse();
        const files = [];
        for (const name of names) {
            files.push(...await this._list(dir.get_child(name), depth - 1, cancellable));
            if (files.length >= MAX_FILES)
                break;
        }
        return files;
    }

    destroy() {
        this._cancellable.cancel();
        this._seen.clear();
        this._windows = {};
    }
}
