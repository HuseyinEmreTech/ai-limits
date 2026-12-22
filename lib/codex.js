const DAY_MINUTES = 24 * 60;

export const CODEX_MARKER = '"rate_limits"';

function windowKey(minutes, fallback) {
    if (!Number.isFinite(minutes))
        return fallback;
    if (minutes < DAY_MINUTES)
        return 'five_hour';
    return minutes <= 7 * DAY_MINUTES ? 'week' : 'month';
}

/** Reads one line of a Codex session file (~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl). */
export function parseCodexLine(line) {
    const {timestamp, type, payload} = JSON.parse(line);
    if (type !== 'event_msg' || payload?.type !== 'token_count')
        return null;

    const limits = payload.rate_limits;
    // Other ids are separate quotas of single models, not the plan's own limit.
    if (!limits || (limits.limit_id ?? 'codex') !== 'codex')
        return null;

    const seenAt = Date.parse(timestamp);
    if (!Number.isFinite(seenAt))
        return null;

    const windows = {};
    for (const [win, fallback] of [[limits.primary, 'five_hour'], [limits.secondary, 'week']]) {
        if (Number.isFinite(win?.used_percent)) {
            windows[windowKey(win.window_minutes, fallback)] = {
                percent: win.used_percent,
                resetsAt: Number(win.resets_at) || 0,
                seenAt,
            };
        }
    }
    return windows;
}
