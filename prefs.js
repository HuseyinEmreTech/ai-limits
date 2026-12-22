import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {setLocale, systemLocale, t} from './lib/format.js';

const LANGUAGES = ['system', 'tr', 'en'];
const INTERVALS = [30, 60, 300, 900, 1800];
const BAR_MODES = ['fullest', 'five_hour', 'week'];

export default class AiLimitsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        setLocale(settings.get_string('language'), systemLocale(GLib.getenv));

        const page = new Adw.PreferencesPage({
            title: t('Genel', 'General'),
            icon_name: 'preferences-system-symbolic',
        });
        window.add(page);

        const sources = new Adw.PreferencesGroup({
            title: t('Kaynaklar', 'Sources'),
        });
        page.add(sources);
        const sourceRows = [
            ['Claude', 'show-claude',
                t('T3 Code günlüklerinden 5 saatlik ve haftalık limitler',
                    '5-hour and weekly limits from T3 Code logs')],
            ['Codex', 'show-codex',
                t('Codex oturum kayıtlarından 5 saatlik ve haftalık limitler',
                    '5-hour and weekly limits from the Codex session files')],
            ['OpenCode Go', 'show-go',
                t('5 saatlik, haftalık ve aylık limitler; anahtar gerekmez',
                    '5-hour, weekly and monthly limits; no key needed')],
            ['Antigravity', 'show-antigravity',
                t('Antigravity CLI (agy) üzerinden 5 saatlik ve haftalık limitler',
                    '5-hour and weekly limits from the Antigravity CLI (agy)')],
        ];
        for (const [title, key, subtitle] of sourceRows) {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            sources.add(row);
        }

        const intervalRow = new Adw.ComboRow({
            title: t('Güncelleme sıklığı', 'Update interval'),
            subtitle: t('Seyrek güncelleme işlemciyi ve pili daha az kullanır',
                'Updating less often uses less processor time and battery'),
            model: Gtk.StringList.new([
                t('30 saniye', '30 seconds'),
                t('1 dakika', '1 minute'),
                t('5 dakika', '5 minutes'),
                t('15 dakika', '15 minutes'),
                t('30 dakika', '30 minutes'),
            ]),
            selected: Math.max(0, INTERVALS.indexOf(settings.get_int('refresh-interval'))),
        });
        intervalRow.connect('notify::selected', () => {
            settings.set_int('refresh-interval', INTERVALS[intervalRow.selected]);
        });
        const intervalGroup = new Adw.PreferencesGroup();
        intervalGroup.add(intervalRow);
        page.add(intervalGroup);

        const barGroup = new Adw.PreferencesGroup({
            title: t('Üst çubuk', 'Top bar'),
            description: t('Üst çubukta hangi pencerenin yüzdesi gösterilsin?',
                'Which window percentage should be shown in the top bar?'),
        });
        const combo = new Adw.ComboRow({
            title: t('Gösterilen pencere', 'Shown window'),
            model: Gtk.StringList.new([
                t('En dolu olan', 'Fullest'),
                t('5 saat', '5 hours'),
                t('Hafta', 'Week'),
            ]),
        });
        const current = BAR_MODES.indexOf(settings.get_string('bar-window'));
        combo.selected = current >= 0 ? current : 0;
        combo.connect('notify::selected', () => {
            const mode = BAR_MODES[combo.selected];
            if (mode)
                settings.set_string('bar-window', mode);
        });
        barGroup.add(combo);
        page.add(barGroup);

        const languageGroup = new Adw.PreferencesGroup({
            title: t('Dil', 'Language'),
        });
        const languageRow = new Adw.ComboRow({
            title: t('Arayüz dili', 'Interface language'),
            model: Gtk.StringList.new([t('Sistem dili', 'System language'), 'Türkçe', 'English']),
            selected: Math.max(0, LANGUAGES.indexOf(settings.get_string('language'))),
        });
        languageRow.connect('notify::selected', () => {
            settings.set_string('language', LANGUAGES[languageRow.selected]);
        });
        languageGroup.add(languageRow);
        page.add(languageGroup);
    }
}
