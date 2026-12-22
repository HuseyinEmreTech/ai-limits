import {
    setLocale, t, effectivePercent, fullestPercent, barPercent, formatPercent,
    sourceBarText, severity, windowName, formatReset, formatAgo, errorText,
} from '../lib/format.js';
import {parseClaudeLine, parseClaudeLog, mergeClaude} from '../lib/claude.js';
import {parseOpenCodeResponse} from '../lib/opencode.js';

let passed = 0;
let failed = 0;

function eq(actual, expected, name) {
    if (JSON.stringify(actual) === JSON.stringify(expected)) {
        passed++;
    } else {
        failed++;
        print(`FAIL ${name}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    }
}

function claudeLine(windows, writtenAt, extra = {}) {
    const payload = {
        type: 'rate_limit_event',
        rate_limit_info: {unifiedWindows: windows},
        written_at: writtenAt,
        ...extra,
    };
    return `[${writtenAt}] NTIVE: ${JSON.stringify({
        provider: 'claudeAgent',
        event: {direction: 'incoming', payload},
    })}`;
}

// format.js
setLocale('system', 'tr_TR.UTF-8');
eq(t('Merhaba', 'Hello'), 'Merhaba', 'tr t');
eq(formatPercent(16), '%16', 'tr percent');
eq(formatPercent(16.6), '%17', 'tr percent rounds');
eq(formatPercent(null), '–', 'unknown percent');
eq(sourceBarText('Claude', 16), 'Claude %16', 'tr bar text');
setLocale('system', 'en_US.UTF-8');
eq(t('Merhaba', 'Hello'), 'Hello', 'en t');
eq(formatPercent(16), '16%', 'en percent');
eq(sourceBarText('Go', 30), 'Go 30%', 'en bar text');

eq(severity(79.9), null, 'severity normal');
eq(severity(80), 'warn', 'severity warn 80');
eq(severity(94.9), 'warn', 'severity warn 94');
eq(severity(95), 'crit', 'severity crit 95');
eq(severity(null), null, 'severity unknown');

const now = 1800000000000;
eq(effectivePercent({percent: 60, resetsAt: 1800000100}, now), 60, 'effective normal');
eq(effectivePercent({percent: 60, resetsAt: 1799999999}, now), 0, 'effective expired');
eq(effectivePercent({percent: 140, resetsAt: 1800000100}, now), 100, 'effective clamped');
eq(effectivePercent(null, now), null, 'effective missing');
eq(fullestPercent({
    five_hour: {percent: 20, resetsAt: 1800000100},
    week: {percent: 70, resetsAt: 1800000100},
    month: {percent: 90, resetsAt: 1799999999},
}, now), 70, 'fullest ignores expired');
eq(fullestPercent({}, now), null, 'fullest empty');
eq(barPercent({status: 'ok', windows: {
    five_hour: {percent: 20, resetsAt: 1800000100},
    week: {percent: 70, resetsAt: 1800000100},
}}, 'five_hour', now), 20, 'bar five_hour');
eq(barPercent({status: 'ok', windows: {
    five_hour: {percent: 20, resetsAt: 1800000100},
    week: {percent: 70, resetsAt: 1800000100},
}}, 'week', now), 70, 'bar week');
eq(barPercent({status: 'ok', windows: {
    five_hour: {percent: 20, resetsAt: 1800000100},
    week: {percent: 70, resetsAt: 1800000100},
}}, 'fullest', now), 70, 'bar fullest');
eq(barPercent({status: 'error', windows: {
    week: {percent: 70, resetsAt: 1800000100},
}}, 'fullest', now), null, 'bar error unknown');

setLocale('system', 'tr_TR.UTF-8');
eq(windowName('five_hour'), '5 saat', 'window name 5h tr');
eq(windowName('week'), 'Hafta', 'window name week tr');
eq(windowName('month'), 'Ay', 'window name month tr');
let resetAt = Math.floor((now + (2 * 3600 + 14 * 60) * 1000) / 1000);
eq(formatReset(resetAt, now), '2 sa 14 dk sonra', 'reset tr hours mins');
resetAt = Math.floor((now + 43 * 60 * 1000 + 20 * 1000) / 1000);
eq(formatReset(resetAt, now), '44 dk sonra', 'reset tr minutes rounds up');
resetAt = Math.floor((now + 7200 * 1000) / 1000);
eq(formatReset(resetAt, now), '2 sa sonra', 'reset tr hours only');
const localLater = new Date(2027, 5, 7, 9, 30, 0);
eq(formatReset(Math.floor(localLater.getTime() / 1000), now), 'Pzt 09:30', 'reset tr weekday');
eq(formatReset(Math.floor((now - 1000) / 1000), now), 'şimdi', 'reset passed');

setLocale('system', 'en_US.UTF-8');
eq(windowName('five_hour'), '5 hours', 'window name 5h en');
eq(windowName('week'), 'Week', 'window name week en');
eq(windowName('month'), 'Month', 'window name month en');
resetAt = Math.floor((now + (2 * 3600 + 14 * 60) * 1000) / 1000);
eq(formatReset(resetAt, now), 'in 2 h 14 min', 'reset en');
eq(formatReset(Math.floor(localLater.getTime() / 1000), now), 'Mon 09:30', 'reset en weekday');

setLocale('system', 'tr_TR.UTF-8');
eq(formatAgo(now - 12 * 60 * 1000, now), '12 dk önce', 'ago tr 12 min');
eq(formatAgo(now - 5 * 1000, now), 'az önce', 'ago tr just now');
eq(formatAgo(now - 2 * 3600 * 1000, now), '2 sa önce', 'ago tr hours');
setLocale('system', 'en_US.UTF-8');
eq(formatAgo(now - 12 * 60 * 1000, now), '12 min ago', 'ago en 12 min');

setLocale('system', 'tr_TR.UTF-8');
eq(errorText('nokey'), 'Anahtar gir', 'error nokey tr');
eq(errorText('auth'), 'API anahtarı geçersiz', 'error auth tr');
eq(errorText('sub', 'No Go'), 'Go aboneliği yok: No Go', 'error sub tr');
eq(errorText('offline'), 'Bağlantı yok', 'error offline tr');
setLocale('system', 'en_US.UTF-8');
eq(errorText('nokey'), 'Enter key', 'error nokey en');
eq(errorText('badjson'), 'Couldn\'t read server response', 'error badjson en');

// claude.js parsing
const line1 = claudeLine({
    five_hour: {utilization: 0.16, resetsAt: 1797967800, status: 'allowed'},
    seven_day: {utilization: 0.05, resetsAt: 1798160400, status: 'allowed'},
}, '2026-12-22T14:30:03.088Z');
const parsed1 = parseClaudeLine(line1);
eq(parsed1.windows.five_hour.percent, 16, 'claude five_hour percent');
eq(parsed1.windows.five_hour.resetsAt, 1797967800, 'claude five_hour resetsAt');
eq(parsed1.windows.week.percent, 5, 'claude week percent');
eq(parsed1.windows.week.resetsAt, 1798160400, 'claude week resetsAt');
eq(parsed1.seenAt, Date.parse('2026-12-22T14:30:03.088Z'), 'claude seenAt');

// escaped fake text inside another message must be ignored
const fakePayload = {
    type: 'message',
    content: '{"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":{"utilization":0.99,"resetsAt":1797967800}}}}',
};
const fakeLine = `[2026-12-22T14:31:00.000Z] NTIVE: ${JSON.stringify({
    provider: 'claudeAgent',
    event: {payload: fakePayload},
})}`;
eq(parseClaudeLine(fakeLine), null, 'escaped fake line ignored');
eq(parseClaudeLog(fakeLine + '\n' + line1, {truncated: false}).windows.five_hour.percent, 16,
    'escaped fake skipped in log');

// partial first line
const partial = line1.slice(line1.indexOf('"written_at"'));
const parsedPartial = parseClaudeLog(partial + '\n' + line1, {truncated: true});
eq(parsedPartial.windows.five_hour.percent, 16, 'partial first line ignored');
const truncatedValid = parseClaudeLog(
    claudeLine({five_hour: {utilization: 0.9, resetsAt: 1}}, '2026-12-22T14:30:03.088Z') + '\n' + line1,
    {truncated: true});
eq(truncatedValid.windows.five_hour.percent, 16, 'dropped first line when truncated');

// only one window in event
const onlyFive = parseClaudeLine(claudeLine(
    {five_hour: {utilization: 0.4, resetsAt: 2000000000}}, '2026-12-22T15:00:00.000Z'));
eq(Object.keys(onlyFive.windows), ['five_hour'], 'only one window returned');
eq(onlyFive.windows.five_hour.percent, 40, 'only one window value');

// newest value per window across events, older does not overwrite
const logText = [
    claudeLine({five_hour: {utilization: 0.2, resetsAt: 2000000000}}, '2026-12-22T14:00:00.000Z'),
    claudeLine({seven_day: {utilization: 0.5, resetsAt: 2000000000}}, '2026-12-22T14:10:00.000Z'),
    claudeLine({five_hour: {utilization: 0.7, resetsAt: 2000000000}}, '2026-12-22T14:20:00.000Z'),
    claudeLine({five_hour: {utilization: 0.1, resetsAt: 2000000000}}, '2026-12-22T13:00:00.000Z'),
].join('\n');
const mergedLog = parseClaudeLog(logText);
eq(mergedLog.windows.five_hour.percent, 70, 'newest five_hour wins');
eq(mergedLog.windows.week.percent, 50, 'newest week wins');

const mergedCache = mergeClaude(
    {windows: {five_hour: {percent: 10, resetsAt: 1, seenAt: 100}}},
    {windows: {
        five_hour: {percent: 90, resetsAt: 1, seenAt: 50},
        week: {percent: 30, resetsAt: 1, seenAt: 120},
    }});
eq(mergedCache.windows.five_hour.percent, 10, 'merge cache keeps newer five_hour');
eq(mergedCache.windows.week.percent, 30, 'merge cache adds new window');

// expired window counts as 0% used
setLocale('system', 'tr_TR.UTF-8');
eq(barPercent({status: 'ok', windows: {
    five_hour: {percent: 16, resetsAt: 1797967800},
}}, 'five_hour', 1797967801000), 0, 'expired claude window is 0');
eq(formatReset(1797967800, 1797967801000), 'şimdi', 'expired reset text');

// opencode.js parsing
const goodReply = JSON.stringify({
    usage: {
        rolling: {status: 'ok', percent: 30, resetsAt: '2026-11-21T15:00:00.000Z'},
        weekly: {status: 'ok', percent: 55, resetsAt: '2026-11-25T15:00:00.000Z'},
        monthly: {status: 'ok', percent: 12, resetsAt: '2026-12-01T15:00:00.000Z'},
    },
});
const good = parseOpenCodeResponse(200, goodReply);
eq(good.ok, true, 'opencode good ok');
eq(good.windows.five_hour.percent, 30, 'opencode rolling percent');
eq(good.windows.five_hour.resetsAt, Math.floor(Date.parse('2026-11-21T15:00:00.000Z') / 1000),
    'opencode rolling reset');
eq(good.windows.week.percent, 55, 'opencode weekly percent');
eq(good.windows.month.percent, 12, 'opencode monthly percent');

eq(parseOpenCodeResponse(401, '{"error":{"message":"Invalid API key"}}'),
    {ok: false, error: 'auth', detail: null, windows: {}}, 'opencode 401');
const forbidden = parseOpenCodeResponse(403, '{"error":{"message":"Go subscription required"}}');
eq(forbidden.ok, false, 'opencode 403 not ok');
eq(forbidden.error, 'sub', 'opencode 403 sub');
eq(forbidden.detail, 'Go subscription required', 'opencode 403 message');
eq(parseOpenCodeResponse(200, 'not json').error, 'badjson', 'opencode bad json');
eq(parseOpenCodeResponse(200, '{"usage":{}}').error, 'badjson', 'opencode missing windows');
eq(parseOpenCodeResponse(200,
    JSON.stringify({usage: {rolling: {percent: 'x', resetsAt: 'bad'}}})).error,
'badjson', 'opencode invalid window');
eq(parseOpenCodeResponse(500, 'oops').error, 'http', 'opencode http error');

// partial reply with only rolling
const partialReply = parseOpenCodeResponse(200, JSON.stringify({
    usage: {rolling: {status: 'ok', percent: 1, resetsAt: '2026-11-21T15:00:00.000Z'}},
}));
eq(partialReply.ok, true, 'opencode partial ok');
eq(Object.keys(partialReply.windows), ['five_hour'], 'opencode partial windows');

print(`${passed} passed, ${failed} failed`);
if (failed > 0)
    imports.system.exit(1);
