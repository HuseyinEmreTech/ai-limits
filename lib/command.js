import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

// The PATH of GNOME Shell often lacks the directories CLIs install themselves into.
function findProgram(name, dirs) {
    const home = GLib.get_home_dir();
    return GLib.find_program_in_path(name) ??
        dirs.map(dir => `${home}/${dir}/${name}`)
            .find(path => GLib.file_test(path, GLib.FileTest.IS_EXECUTABLE));
}

async function run(argv, cancellable) {
    const launcher = new Gio.SubprocessLauncher({
        flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
    });
    // Some CLIs treat the working directory as a project; keep it off the home directory.
    launcher.set_cwd(GLib.get_tmp_dir());
    launcher.setenv('NO_COLOR', '1', true);
    const process = launcher.spawnv(argv);
    try {
        const [stdout] = await process.communicate_utf8_async(null, cancellable);
        return stdout;
    } catch (e) {
        process.force_exit();
        throw e;
    }
}

// After this many seconds a command that has not answered is stopped and run again.
const TIMEOUT = 120;

/** Asks an installed CLI for the limits, so its login never passes through here. */
export class CommandSource {
    constructor({program, dirs, args, parser, onUpdate}) {
        this._program = program;
        this._dirs = dirs;
        this._args = args;
        this._parser = parser;
        this._onUpdate = onUpdate;
        this._cancellable = null;
        this._askedAt = 0;
        this.state = {status: 'loading', windows: {}};
    }

    /** @param {number} minAge - do nothing if the last request is newer, in seconds */
    refresh(minAge) {
        const now = Date.now();
        const age = (now - this._askedAt) / 1000;
        if (age < minAge || (this._cancellable && age < TIMEOUT))
            return;
        this._askedAt = now;

        this._cancellable?.cancel();
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        this._ask(cancellable).catch(e => {
            if (!cancellable.is_cancelled())
                logError(e, `AI Coding Limits: could not ask ${this._program}`);
            return {status: 'error', error: 'failed', windows: {}};
        }).then(state => {
            if (cancellable.is_cancelled())
                return;
            this._cancellable = null;
            // A temporary outage keeps the last good values on screen.
            if (state.error === 'failed' && this.state.status === 'ok')
                state = this.state;
            this.state = state;
            this._onUpdate();
        });
    }

    async _ask(cancellable) {
        const program = findProgram(this._program, this._dirs);
        if (!program)
            return {status: 'error', error: 'missing', windows: {}};
        const reply = await run([program, ...this._args], cancellable);
        return this._parser(reply, Date.now());
    }

    destroy() {
        this._cancellable?.cancel();
        this._cancellable = null;
    }
}
