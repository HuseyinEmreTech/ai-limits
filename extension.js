import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {CLAUDE_MARKER, parseClaudeLine} from './lib/claude.js';
import {CODEX_MARKER, parseCodexLine} from './lib/codex.js';
import {LogSource} from './lib/logs.js';
import {CommandSource} from './lib/command.js';
import {parseOpenCodeOutput} from './lib/opencode.js';
import {parseAntigravityOutput} from './lib/antigravity.js';
import {
    setLocale, systemLocale, t, barPercent, formatPercent, sourceBarText, severity,
    windowName, formatReset, formatAgo, lastSeen, statusText, effectivePercent,
} from './lib/format.js';

const SOURCES = [
    {id: 'claude', name: 'Claude', icon: 'claude'},
    {id: 'codex', name: 'Codex', icon: 'codex'},
    {id: 'go', name: 'OpenCode Go', icon: 'opencode'},
    {id: 'antigravity', name: 'Antigravity', icon: 'antigravity'},
];
const ANTIGRAVITY_GROUPS = [
    {id: 'gemini', label: 'Gemini'},
    {id: 'other', label: 'Claude / GPT'},
];
const WINDOWS = ['five_hour', 'week', 'month'];
const BAR_WIDTH = 90;

// In seconds. The timer may fire a little early, which the slack makes up for.
const TICK = 30;
const TICK_SLACK = 5;

function makeTextItem(text) {
    return new PopupMenu.PopupMenuItem(text, {
        reactive: false,
        can_focus: true,
        style_class: 'ai-limits-subtext',
    });
}

function makeWindowRow(key, win, now) {
    const name = windowName(key);
    const percent = effectivePercent(win, now);
    const percentText = formatPercent(percent);
    const resetText = formatReset(win.resetsAt, now);
    const level = severity(percent);

    const row = new PopupMenu.PopupBaseMenuItem({
        activate: false,
        hover: false,
        style_class: 'ai-limits-row',
    });
    row.accessible_name = [`${name}: ${percentText}`, resetText].filter(Boolean).join(', ');
    const addLabel = (text, styleClass) => row.add_child(new St.Label({
        text,
        style_class: styleClass,
        y_align: Clutter.ActorAlign.CENTER,
    }));

    addLabel(name, 'ai-limits-window-name');
    const track = new St.BoxLayout({
        style_class: 'ai-limits-bar',
        y_align: Clutter.ActorAlign.CENTER,
    });
    track.add_child(new St.Widget({
        style_class: level ? `ai-limits-fill ai-limits-fill-${level}` : 'ai-limits-fill',
        style: `width: ${Math.round(BAR_WIDTH * percent / 100)}px;`,
    }));
    row.add_child(track);
    addLabel(percentText, 'ai-limits-percent');
    addLabel(resetText, 'ai-limits-reset');
    return row;
}

export default class AiLimitsExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._applyLanguage();

        const home = GLib.get_home_dir();
        const onUpdate = () => this._render();
        this._sources = {
            claude: new LogSource({
                dir: `${home}/.t3/userdata/logs/provider`,
                fileRe: /\.log(\.\d+)?$/,
                marker: CLAUDE_MARKER,
                parseLine: parseClaudeLine,
                onUpdate,
            }),
            codex: new LogSource({
                dir: `${GLib.getenv('CODEX_HOME') || `${home}/.codex`}/sessions`,
                depth: 3,
                fileRe: /^rollout-.*\.jsonl$/,
                marker: CODEX_MARKER,
                parseLine: parseCodexLine,
                onUpdate,
            }),
            // --standalone answers from the service if it runs, otherwise makes a temporary one.
            go: new CommandSource({
                program: 'opencode',
                dirs: ['.opencode/bin', '.local/bin'],
                args: ['api', '--standalone', 'GET', '/api/experimental/usage/limits'],
                parser: parseOpenCodeOutput,
                onUpdate,
            }),
            antigravity: new CommandSource({
                program: 'agy',
                dirs: ['.local/bin'],
                args: ['usage', '--json'],
                parser: parseAntigravityOutput,
                onUpdate,
            }),
        };

        this._indicator = new PanelMenu.Button(0.0, 'AI Coding Limits');
        this._panelBox = new St.BoxLayout({style_class: 'ai-limits-panel-box'});
        this._indicator.add_child(this._panelBox);
        this._menuOpenId = this._indicator.menu.connect('open-state-changed', (_menu, open) => {
            if (open)
                this._refresh(TICK - TICK_SLACK);
        });
        this._render();
        Main.panel.addToStatusArea(this.uuid, this._indicator);

        this._settings.connectObject('changed', (_settings, key) => {
            if (key === 'language')
                this._applyLanguage();
            this._render();
            this._refresh(this._maxAge());
        }, this);

        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, TICK, () => {
            this._render();
            this._refresh(this._maxAge());
            return GLib.SOURCE_CONTINUE;
        });
        this._refresh(0);
    }

    disable() {
        GLib.source_remove(this._timerId);
        this._timerId = null;
        this._settings.disconnectObject(this);
        this._settings = null;
        for (const source of Object.values(this._sources))
            source.destroy();
        this._sources = null;
        this._indicator.menu.disconnect(this._menuOpenId);
        this._menuOpenId = null;
        this._panelBox.destroy();
        this._panelBox = null;
        this._indicator.destroy();
        this._indicator = null;
    }

    _applyLanguage() {
        setLocale(this._settings.get_string('language'), systemLocale(GLib.getenv));
    }

    _maxAge() {
        return this._settings.get_int('refresh-interval') - TICK_SLACK;
    }

    _enabledSources() {
        return SOURCES.filter(({id}) => this._settings.get_boolean(`show-${id}`));
    }

    _refresh(maxAge) {
        for (const {id} of this._enabledSources())
            this._sources[id].refresh(maxAge);
    }

    _icon(name) {
        return Gio.icon_new_for_string(`${this.path}/icons/${name}-symbolic.svg`);
    }

    _render() {
        const now = Date.now();
        this._renderPanel(now);
        this._renderMenu(now);
    }

    _renderPanel(now) {
        const mode = this._settings.get_string('bar-window');
        const parts = this._enabledSources()
            .map(source => ({
                ...source,
                percent: barPercent(this._sources[source.id].state, mode, now,
                    source.id === 'antigravity' ? 'gemini' : ''),
            }))
            .filter(({percent}) => percent !== null);

        this._panelBox.destroy_all_children();
        for (const {icon, percent} of parts) {
            const level = severity(percent);
            const box = new St.BoxLayout({
                style_class: level
                    ? `ai-limits-panel-source ai-limits-${level}`
                    : 'ai-limits-panel-source',
            });
            box.add_child(this._panelIcon(icon));
            box.add_child(new St.Label({
                text: formatPercent(percent),
                y_align: Clutter.ActorAlign.CENTER,
            }));
            this._panelBox.add_child(box);
        }
        if (parts.length === 0)
            this._panelBox.add_child(this._panelIcon('limits'));

        this._indicator.accessible_name = [
            t('AI Limitleri', 'AI Coding Limits'),
            ...parts.map(({name, percent}) => sourceBarText(name, percent)),
        ].join(', ');
    }

    _panelIcon(name) {
        return new St.Icon({
            gicon: this._icon(name),
            style_class: 'ai-limits-panel-icon',
            y_align: Clutter.ActorAlign.CENTER,
        });
    }

    _renderMenu(now) {
        const menu = this._indicator.menu;
        menu.removeAll();

        for (const {id, name, icon} of this._enabledSources()) {
            this._addHeading(name, icon);
            const {state} = this._sources[id];
            if (state.status !== 'ok') {
                menu.addMenuItem(makeTextItem(statusText(id, state)));
                continue;
            }
            if (id === 'antigravity') {
                this._addAntigravityRows(state.windows, now);
            } else {
                for (const key of WINDOWS) {
                    if (state.windows[key])
                        menu.addMenuItem(makeWindowRow(key, state.windows[key], now));
                }
            }
            menu.addMenuItem(makeTextItem(
                t('Son görülme: ', 'Last seen: ') + formatAgo(lastSeen(state.windows), now)));
        }

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction(t('Yenile', 'Refresh'), () => this._refresh(0));
        menu.addAction(t('Ayarlar', 'Settings'), () => this.openPreferences());
    }

    _addAntigravityRows(windows, now) {
        const menu = this._indicator.menu;
        for (const group of ANTIGRAVITY_GROUPS) {
            const keys = WINDOWS.filter(key => windows[`${group.id}_${key}`]);
            if (!keys.length)
                continue;
            menu.addMenuItem(new PopupMenu.PopupMenuItem(group.label, {
                reactive: false,
                can_focus: false,
                style_class: 'ai-limits-group',
            }));
            for (const key of keys)
                menu.addMenuItem(makeWindowRow(key, windows[`${group.id}_${key}`], now));
        }
    }

    _addHeading(text, icon) {
        this._indicator.menu.addMenuItem(new PopupMenu.PopupImageMenuItem(
            text, this._icon(icon), {reactive: false, style_class: 'ai-limits-heading'}));
    }
}
