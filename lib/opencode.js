const WINDOW_MAP = {rolling: 'five_hour', weekly: 'week', monthly: 'month'};

export function parseOpenCodeOutput(text, seenAt) {
    let data;
    try {
        ({data} = JSON.parse(text));
    } catch {
        return {status: 'error', error: 'failed', windows: {}};
    }
    if (data === null)
        return {status: 'error', error: 'login', windows: {}};
    if (!data)
        return {status: 'error', error: 'failed', windows: {}};
    if (!data.go)
        return {status: 'error', error: 'sub', windows: {}};

    const windows = {};
    for (const [source, key] of Object.entries(WINDOW_MAP)) {
        const win = data.go[source];
        if (Number.isFinite(win?.percent)) {
            windows[key] = {
                percent: win.percent,
                resetsAt: Math.floor(Number(win.resetsAt) / 1000) || 0,
                seenAt,
            };
        }
    }
    return Object.keys(windows).length
        ? {status: 'ok', windows}
        : {status: 'error', error: 'failed', windows};
}
