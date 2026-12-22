const GROUP_MAP = {gemini: 'gemini', '3p': 'other'};
const WINDOW_MAP = {'5h': 'five_hour', weekly: 'week'};

const failed = () => ({status: 'error', error: 'failed', windows: {}});

export function parseAntigravityOutput(text, seenAt) {
    let reply;
    try {
        reply = JSON.parse(text);
    } catch {
        return failed();
    }
    const groups = reply?.command?.data?.groups;
    if (reply?.status !== 'SUCCESS' || !Array.isArray(groups))
        return failed();

    const windows = {};
    for (const group of groups) {
        for (const bucket of group?.buckets ?? []) {
            if (bucket?.disabled)
                continue;
            const [prefix] = String(bucket?.id ?? '').split('-');
            const groupKey = GROUP_MAP[prefix];
            const windowKey = WINDOW_MAP[bucket?.window];
            if (!groupKey || !windowKey || !Number.isFinite(bucket.remaining_fraction))
                continue;
            const resetsAt = Date.parse(bucket.reset_time);
            windows[`${groupKey}_${windowKey}`] = {
                percent: Math.round((1 - bucket.remaining_fraction) * 10000) / 100,
                resetsAt: Number.isFinite(resetsAt) ? Math.floor(resetsAt / 1000) : 0,
                seenAt,
            };
        }
    }
    return Object.keys(windows).length ? {status: 'ok', windows} : failed();
}
