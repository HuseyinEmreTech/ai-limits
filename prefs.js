import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {lookupKey, storeKey} from './lib/secret.js';
import {setLocale, systemLocale, t} from './lib/format.js';

const LANGUAGES = ['system', 'tr', 'en'];
const BAR_MODES = ['fullest', 'five_hour', 'week'];

export default class AiLimitsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        setLocale(settings.get_string('language'), systemLocale(GLib.getenv));
        window._settings = settings;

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
            ['OpenCode Go', 'show-go',
                t('Resmi API üzerinden 5 saatlik, haftalık ve aylık limitler',
                    '5-hour, weekly and monthly limits from the official API')],
            ['Antigravity', 'show-antigravity',
                t('Yalnızca bilgi satırı gösterilir', 'Shows an information row only')],
        ];
        for (const [title, key, subtitle] of sourceRows) {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            sources.add(row);
        }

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

        const languageRow = new Adw.ComboRow({
            title: t('Dil', 'Language'),
            model: Gtk.StringList.new([t('Sistem dili', 'System language'), 'Türkçe', 'English']),
            selected: Math.max(0, LANGUAGES.indexOf(settings.get_string('language'))),
        });
        languageRow.connect('notify::selected', () => {
            settings.set_string('language', LANGUAGES[languageRow.selected]);
        });
        barGroup.add(languageRow);

        const keyGroup = new Adw.PreferencesGroup({
            title: 'OpenCode Go',
            description: t('Anahtar yalnızca GNOME anahtar halkasında saklanır.',
                'The key is stored only in the GNOME keyring.'),
        });
        const helpRow = new Adw.ActionRow({
            title: t('API anahtarı', 'API key'),
            subtitle: t('Kişisel API anahtarını opencode.ai/console adresinden oluştur.',
                'Create a personal API key at opencode.ai/console.'),
        });
        const link = new Gtk.LinkButton({
            uri: 'https://opencode.ai/console',
            label: 'opencode.ai/console',
            valign: Gtk.Align.CENTER,
        });
        helpRow.add_suffix(link);
        helpRow.activatable_widget = link;
        keyGroup.add(helpRow);

        const entry = new Adw.PasswordEntryRow({
            title: t('API anahtarı', 'API key'),
        });
        entry.show_apply_button = true;
        keyGroup.add(entry);
        page.add(keyGroup);

        const cancellable = new Gio.Cancellable();
        window.connect('close-request', () => {
            cancellable.cancel();
            return false;
        });

        entry.connect('notify::text', () => {
            entry.title = t('API anahtarı', 'API key');
        });
        const save = async () => {
            const key = entry.text.trim();
            try {
                await storeKey(key, cancellable);
                entry.title = t('API anahtarı (kaydedildi)', 'API key (saved)');
            } catch {
                entry.title = t('Anahtarı kaydetme başarısız', 'Could not save key');
            }
        };
        entry.connect('apply', () => save());
        entry.connect('entry-activated', () => save());

        lookupKey(cancellable).then(key => {
            if (key && !cancellable.is_cancelled())
                entry.text = key;
        }).catch(() => {
            // anahtar halkası yoksa alan boş kalır
        });
    }
}
