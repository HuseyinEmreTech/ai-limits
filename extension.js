import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {ClaudeSource} from './lib/claude.js';
import {OpenCodeSource} from './lib/opencode.js';
import {
    setLocale, systemLocale, t, barPercent, formatPercent, sourceBarText, severity,
    windowName, formatReset, formatAgo, errorText, effectivePercent,
} from './lib/format.js';

const CLAUDE_WINDOWS = ['five_hour', 'week'];
const GO_WINDOWS = ['five_hour', 'week', 'month'];

function makeLabelItem(text, styleClass, canFocus = false) {
    const item = new PopupMenu.PopupMenuItem(text, {
        reactive: false,
        activate: false,
        can_focus: canFocus,
        style_class: styleClass,
    });
    item.accessible_name = text;
    return item;
}

function makeWindowRow(key, win, now) {
    const row = new PopupMenu.PopupBaseMenuItem({
        activate: false,
        hover: false,
        can_focus: true,
        style_class: 'ai-limits-row',
    });
    const name = windowName(key);
    const percent = effectivePercent(win, now);
    const percentText = formatPercent(percent);
    const resetText = formatReset(win.resetsAt, now);
    const sev = severity(percent);

    const nameLabel = new St.Label({
        text: name,
        style_class: 'ai-limits-window-name',
        y_align: Clutter.ActorAlign.CENTER,
    });
    const track = new St.BoxLayout({
        style_class: 'ai-limits-bar',
        y_align: Clutter.ActorAlign.CENTER,
    });
    const fill = new St.Widget({
        style_class: `ai-limits-fill${sev ? ` ai-limits-fill-${sev}` : ''}`,
        y_align: Clutter.ActorAlign.CENTER,
    });
    fill.style = `width: ${Math.round(90 * (percent ?? 0) / 100)}px;`;
    track.add_child(fill);
    const percentLabel = new St.Label({
        text: percentText,
        style_class: 'ai-limits-percent',
        y_align: Clutter.ActorAlign.CENTER,
    });
    const resetLabel = new St.Label({
        text: resetText,
        style_class: 'ai-limits-reset',
        y_align: Clutter.ActorAlign.CENTER,
    });

    row.add_child(nameLabel);
    row.add_child(track);
    row.add_child(percentLabel);
    row.add_child(resetLabel);
    row.accessible_name = resetText
        ? `${name}: ${percentText}, ${resetText}`
        : `${name}: ${percentText}`;
    return row;
}

export default class AiLimitsExtension extends Extension {
    enable() {
        this._destroyed = false;
        this._settings = this.getSettings();
        this._applyLanguage();
        this._settingsId = this._settings.connect('changed', (_settings, key) => {
            if (this._destroyed)
                return;
            if (key === 'show-go') {
                if (this._settings.get_boolean('show-go'))
                    this._opencode?.refresh();
                else
                    this._opencode?.cancel();
            } else if (key === 'show-claude' && this._settings.get_boolean('show-claude')) {
                this._claude?.scan();
            } else if (key === 'language') {
                this._applyLanguage();
            }
            this._render();
        });

        const onUpdate = () => {
            if (!this._destroyed)
                this._render();
        };
        const logDir = GLib.build_filenamev([
            GLib.get_home_dir(), '.t3', 'userdata', 'logs', 'provider',
        ]);
        this._claude = new ClaudeSource({logDir, onUpdate});
        this._opencode = new OpenCodeSource({onUpdate});

        this._indicator = new PanelMenu.Button(0.0, 'AI Limitleri', false);
        this._panelBox = new St.BoxLayout({
            style_class: 'ai-limits-panel-box',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._indicator.add_child(this._panelBox);

        this._keyController = new Clutter.KeyController();
        this._keyHandlerId = this._keyController.connect('key-press', () => {
            const [, symbol] = this._keyController.get_key();
            if (symbol === Clutter.KEY_Return ||
                symbol === Clutter.KEY_KP_Enter ||
                symbol === Clutter.KEY_space ||
                symbol === Clutter.KEY_KP_Space) {
                this._indicator.menu.toggle();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._indicator.add_action(this._keyController);

        Main.panel.addToStatusArea('ai-limits', this._indicator);

        this._menuOpenId = this._indicator.menu.connect('open-state-changed', (_menu, open) => {
            if (!open || this._destroyed)
                return;
            this._render();
            if (this._settings.get_boolean('show-claude'))
                this._claude?.scan();
            if (this._settings.get_boolean('show-go'))
                this._opencode?.refresh();
        });

        this._tickId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
            if (this._destroyed)
                return GLib.SOURCE_REMOVE;
            if (this._settings.get_boolean('show-claude'))
                this._claude?.scan();
            this._render();
            return GLib.SOURCE_CONTINUE;
        });
        this._goTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
            if (this._destroyed)
                return GLib.SOURCE_REMOVE;
            if (this._settings.get_boolean('show-go'))
                this._opencode?.refresh();
            return GLib.SOURCE_CONTINUE;
        });

        this._render();
        if (this._settings.get_boolean('show-claude'))
            this._claude.scan();
        if (this._settings.get_boolean('show-go'))
            this._opencode.refresh();
    }

    _applyLanguage() {
        setLocale(this._settings.get_string('language'), systemLocale(GLib.getenv));
    }

    _render() {
        if (this._destroyed || !this._indicator)
            return;
        this._renderPanel();
        this._renderMenu();
    }

    _renderPanel() {
        const now = Date.now();
        const mode = this._settings.get_string('bar-window');
        const parts = [];

        if (this._settings.get_boolean('show-claude')) {
            const p = barPercent(this._claude.state, mode, now);
            parts.push({label: 'Claude', percent: p});
        }
        if (this._settings.get_boolean('show-go')) {
            const p = barPercent(this._opencode.state, mode, now);
            parts.push({label: 'Go', percent: p});
        }

        let child;
        while ((child = this._panelBox.get_first_child()))
            child.destroy();

        this._indicator.visible = parts.length > 0;
        for (const part of parts) {
            const sev = severity(part.percent);
            const label = new St.Label({
                text: sourceBarText(part.label, part.percent),
                y_align: Clutter.ActorAlign.CENTER,
            });
            if (sev)
                label.add_style_class_name(`ai-limits-${sev}`);
            this._panelBox.add_child(label);
        }
        const summary = parts.map(p => sourceBarText(p.label, p.percent)).join(', ');
        this._indicator.accessible_name = summary
            ? `${t('AI Limitleri', 'AI Limits')}: ${summary}`
            : t('AI Limitleri', 'AI Limits');
    }

    _renderMenu() {
        const menu = this._indicator.menu;
        menu.removeAll();
        const now = Date.now();

        let any = false;
        if (this._settings.get_boolean('show-claude')) {
            any = true;
            this._addClaude(menu, now);
        }
        if (this._settings.get_boolean('show-go')) {
            any = true;
            this._addGo(menu, now);
        }
        if (this._settings.get_boolean('show-antigravity')) {
            any = true;
            menu.addMenuItem(makeLabelItem('Antigravity', 'ai-limits-heading'));
            menu.addMenuItem(makeLabelItem(
                t('Google buna izinli bir yol sunmuyor, Antigravity ayarlarından bakabilirsin.',
                    'Google does not offer an allowed way to read this; you can check Antigravity settings.'),
                'ai-limits-subtext', true));
        }
        if (!any) {
            menu.addMenuItem(makeLabelItem(
                t('Etkin kaynak yok', 'No sources enabled'), 'ai-limits-subtext', true));
        }

        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        const refresh = menu.addAction(t('Yenile', 'Refresh'), () => {
            if (this._settings.get_boolean('show-claude'))
                this._claude?.scan();
            if (this._settings.get_boolean('show-go'))
                this._opencode?.refresh({force: true});
        });
        refresh.accessible_name = t('Yenile', 'Refresh');
        const settingsItem = menu.addAction(t('Ayarlar', 'Settings'), () => {
            menu.close();
            this.openPreferences();
        });
        settingsItem.accessible_name = t('Ayarlar', 'Settings');
    }

    _addClaude(menu, now) {
        menu.addMenuItem(makeLabelItem('Claude', 'ai-limits-heading'));
        const state = this._claude.state;
        if (state.status === 'loading' || state.status === 'idle') {
            menu.addMenuItem(makeLabelItem(t('Yükleniyor…', 'Loading…'), 'ai-limits-subtext', true));
            return;
        }
        if (state.status === 'empty') {
            menu.addMenuItem(makeLabelItem(errorText('empty'), 'ai-limits-subtext', true));
            return;
        }
        for (const key of CLAUDE_WINDOWS) {
            const win = state.windows?.[key];
            if (win)
                menu.addMenuItem(makeWindowRow(key, win, now));
        }
        if (state.lastSeen) {
            const text = t('Son görülme: ', 'Last seen: ') + formatAgo(state.lastSeen, now);
            menu.addMenuItem(makeLabelItem(text, 'ai-limits-subtext', true));
        }
    }

    _addGo(menu, now) {
        menu.addMenuItem(makeLabelItem('OpenCode Go', 'ai-limits-heading'));
        const state = this._opencode.state;
        if (state.status === 'idle' || state.status === 'loading') {
            menu.addMenuItem(makeLabelItem(t('Yükleniyor…', 'Loading…'), 'ai-limits-subtext', true));
            return;
        }
        if (state.status === 'error') {
            if (state.error === 'nokey') {
                const item = menu.addAction(errorText('nokey'), () => {
                    menu.close();
                    this.openPreferences();
                });
                item.accessible_name = errorText('nokey');
            } else {
                menu.addMenuItem(makeLabelItem(
                    errorText(state.error, state.detail), 'ai-limits-subtext', true));
            }
            return;
        }
        for (const key of GO_WINDOWS) {
            const win = state.windows?.[key];
            if (win)
                menu.addMenuItem(makeWindowRow(key, win, now));
        }
    }

    disable() {
        this._destroyed = true;
        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._tickId = 0;
        }
        if (this._goTimerId) {
            GLib.source_remove(this._goTimerId);
            this._goTimerId = 0;
        }
        if (this._settingsId) {
            this._settings.disconnect(this._settingsId);
            this._settingsId = 0;
        }
        if (this._indicator) {
            if (this._menuOpenId) {
                this._indicator.menu.disconnect(this._menuOpenId);
                this._menuOpenId = 0;
            }
            if (this._keyController) {
                if (this._keyHandlerId)
                    this._keyController.disconnect(this._keyHandlerId);
                this._indicator.remove_action(this._keyController);
            }
            this._indicator.destroy();
            this._indicator = null;
        }
        this._keyController = null;
        this._keyHandlerId = 0;
        this._panelBox = null;
        this._claude?.destroy();
        this._claude = null;
        this._opencode?.destroy();
        this._opencode = null;
        this._settings = null;
    }
}
