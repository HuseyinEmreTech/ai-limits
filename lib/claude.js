const LINE_RE = /^\[[^\]]+\]\s+\w+:\s+(\{.*\})\s*$/;
const WINDOW_MAP = {five_hour: 'five_hour', seven_day: 'week'};

export const CLAUDE_MARKER = 'rate_limit_event';

/** Reads one line of a T3 Code provider log: `[time] KIND: {json}`. */
export function parseClaudeLine(line) {
    const match = LINE_RE.exec(line);
    if (!match)
        return null;
    const payload = JSON.parse(match[1]).event?.payload;
    if (payload?.type !== 'rate_limit_event')
        return null;

    const seenAt = Date.parse(payload.written_at ?? line.slice(1, line.indexOf(']')));
    if (!Number.isFinite(seenAt))
        return null;

    const windows = {};
    for (const [source, key] of Object.entries(WINDOW_MAP)) {
        const win = payload.rate_limit_info?.unifiedWindows?.[source];
        if (Number.isFinite(win?.utilization)) {
            windows[key] = {
                percent: win.utilization * 100,
                resetsAt: Number(win.resetsAt) || 0,
                seenAt,
            };
        }
    }
    return windows;
}
