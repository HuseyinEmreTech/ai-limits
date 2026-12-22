let lang = 'en';

/** Uses the system language unless `choice` is 'tr' or 'en'. */
export function setLocale(choice, system) {
    const tag = ['tr', 'en'].includes(choice) ? choice : system;
    lang = String(tag ?? '').toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export function systemLocale(getenv) {
    return getenv('LC_ALL') || getenv('LC_MESSAGES') || getenv('LANG') || '';
}

export function t(tr, en) {
    return lang === 'tr' ? tr : en;
}

export function effectivePercent(win, nowMs) {
    if (!win || typeof win.percent !== 'number' || Number.isNaN(win.percent))
        return null;
    if (win.resetsAt && win.resetsAt * 1000 <= nowMs)
        return 0;
    return Math.max(0, Math.min(100, win.percent));
}

export function fullestPercent(windows, nowMs) {
    if (!windows)
        return null;
    let max = null;
    for (const win of Object.values(windows)) {
        const p = effectivePercent(win, nowMs);
        if (p !== null && (max === null || p > max))
            max = p;
    }
    return max;
}

export function barPercent(state, mode, nowMs, prefix = '') {
    if (!state || state.status !== 'ok' || !state.windows)
        return null;
    const key = name => prefix ? `${prefix}_${name}` : name;
    if (mode === 'five_hour')
        return effectivePercent(state.windows[key('five_hour')], nowMs);
    if (mode === 'week')
        return effectivePercent(state.windows[key('week')], nowMs);
    return fullestPercent({
        five_hour: state.windows[key('five_hour')],
        week: state.windows[key('week')],
        month: state.windows[key('month')],
    }, nowMs);
}

export function formatPercent(percent) {
    if (percent === null || percent === undefined || Number.isNaN(percent))
        return '–';
    const n = Math.round(percent);
    return lang === 'tr' ? `%${n}` : `${n}%`;
}

export function sourceBarText(label, percent) {
    return `${label} ${formatPercent(percent)}`;
}

export function severity(percent) {
    if (percent === null || percent === undefined)
        return null;
    if (percent >= 95)
        return 'crit';
    if (percent >= 80)
        return 'warn';
    return null;
}

export function windowName(key) {
    switch (key) {
    case 'five_hour':
        return t('5 saat', '5 hours');
    case 'week':
        return t('Hafta', 'Week');
    case 'month':
        return t('Ay', 'Month');
    default:
        return key;
    }
}

export function formatReset(resetsAtSec, nowMs) {
    if (!resetsAtSec)
        return '';
    const diff = resetsAtSec * 1000 - nowMs;
    if (diff <= 0)
        return t('şimdi', 'now');

    if (diff < 24 * 3600 * 1000) {
        const totalMin = Math.ceil(diff / 60000);
        const h = Math.floor(totalMin / 60);
        const m = totalMin % 60;
        if (lang === 'tr') {
            if (h === 0)
                return `${Math.max(1, m)} dk sonra`;
            if (m === 0)
                return `${h} sa sonra`;
            return `${h} sa ${m} dk sonra`;
        }
        if (h === 0)
            return `in ${Math.max(1, m)} min`;
        if (m === 0)
            return `in ${h} h`;
        return `in ${h} h ${m} min`;
    }

    const d = new Date(resetsAtSec * 1000);
    const day = d.getDay();
    const daysTr = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
    const daysEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${lang === 'tr' ? daysTr[day] : daysEn[day]} ${hh}:${mm}`;
}

export function formatAgo(seenMs, nowMs) {
    if (!seenMs)
        return '';
    const diff = Math.max(0, nowMs - seenMs);
    if (diff < 60000)
        return t('az önce', 'just now');
    const m = Math.floor(diff / 60000);
    if (m < 60)
        return t(`${m} dk önce`, `${m} min ago`);
    const h = Math.floor(m / 60);
    if (h < 24)
        return t(`${h} sa önce`, `${h} h ago`);
    const d = Math.floor(h / 24);
    return t(`${d} gün önce`, `${d} d ago`);
}

export function lastSeen(windows) {
    return Math.max(0, ...Object.values(windows).map(win => win.seenAt ?? 0));
}

export function statusText(source, {status, error}) {
    if (status === 'loading')
        return t('Yükleniyor…', 'Loading…');
    if (status === 'empty') {
        return source === 'claude'
            ? t('T3 Code günlüklerinde veri yok', 'No data in the T3 Code logs')
            : t('Codex oturum kayıtlarında veri yok', 'No data in the Codex sessions');
    }
    switch (error) {
    case 'missing':
        return source === 'antigravity'
            ? t('Antigravity CLI (agy) kurulu değil', 'The Antigravity CLI (agy) is not installed')
            : t('OpenCode kurulu değil', 'OpenCode is not installed');
    case 'login':
        return t('OpenCode\'da oturum açılmamış', 'Not signed in to OpenCode');
    case 'sub':
        return t('Go aboneliği yok', 'No Go subscription');
    default:
        return source === 'antigravity'
            ? t('Antigravity\'den okunamadı', 'Could not read from Antigravity')
            : t('OpenCode\'dan okunamadı', 'Could not read from OpenCode');
    }
}
