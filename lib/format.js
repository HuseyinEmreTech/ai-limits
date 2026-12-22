let lang = 'en';

/** `choice` 'tr' ya da 'en' değilse sistem dili kullanılır. */
export function setLocale(choice, system) {
    const tag = ['tr', 'en'].includes(choice) ? choice : system;
    lang = String(tag ?? '').toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

export function systemLocale(getenv) {
    return getenv('LC_ALL') || getenv('LC_MESSAGES') || getenv('LANG') || '';
}

export function getLocale() {
    return lang;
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

export function barPercent(state, mode, nowMs) {
    if (!state || state.status !== 'ok' || !state.windows)
        return null;
    if (mode === 'five_hour')
        return effectivePercent(state.windows.five_hour, nowMs);
    if (mode === 'week')
        return effectivePercent(state.windows.week, nowMs);
    return fullestPercent(state.windows, nowMs);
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

export function errorText(code, detail) {
    const safeDetail = typeof detail === 'string' && detail.length
        ? detail.replace(/\s+/g, ' ').slice(0, 120)
        : '';
    switch (code) {
    case 'nokey':
        return t('Anahtar gir', 'Enter key');
    case 'auth':
        return t('API anahtarı geçersiz', 'Invalid API key');
    case 'sub':
        return safeDetail
            ? t(`Go aboneliği yok: ${safeDetail}`, `No Go subscription: ${safeDetail}`)
            : t('Go aboneliği yok', 'No Go subscription');
    case 'offline':
        return t('Bağlantı yok', 'No connection');
    case 'badjson':
    case 'http':
        return t('Sunucu yanıtı okunamadı', 'Couldn\'t read server response');
    case 'empty':
        return t('T3 Code günlüğünde veri yok', 'No data in T3 Code logs');
    default:
        return t('Bilinmeyen hata', 'Unknown error');
    }
}
