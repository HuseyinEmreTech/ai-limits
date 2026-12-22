import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {
    setLocale, t, effectivePercent, fullestPercent, barPercent, formatPercent,
    sourceBarText, severity, windowName, formatReset, formatAgo, lastSeen, statusText,
} from '../lib/format.js';
import {CLAUDE_MARKER, parseClaudeLine} from '../lib/claude.js';
import {CommandSource} from '../lib/command.js';
import {CODEX_MARKER, parseCodexLine} from '../lib/codex.js';
import {LogSource, mergeWindows, parseLog} from '../lib/logs.js';
import {parseOpenCodeOutput} from '../lib/opencode.js';
import {parseAntigravityOutput} from '../lib/antigravity.js';

const CLAUDE = {marker: CLAUDE_MARKER, parseLine: parseClaudeLine};
const CODEX = {marker: CODEX_MARKER, parseLine: parseCodexLine};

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
eq(barPercent({status: 'ok', windows: {
    gemini_five_hour: {percent: 24, resetsAt: 1800000100},
    gemini_week: {percent: 6, resetsAt: 1800000100},
    other_week: {percent: 100, resetsAt: 1800000100},
}}, 'fullest', now, 'gemini'), 24, 'bar antigravity gemini fullest');
eq(barPercent({status: 'ok', windows: {
    gemini_five_hour: {percent: 24, resetsAt: 1800000100},
    gemini_week: {percent: 6, resetsAt: 1800000100},
    other_week: {percent: 100, resetsAt: 1800000100},
}}, 'week', now, 'gemini'), 6, 'bar antigravity gemini week');
eq(barPercent({status: 'ok', windows: {
    gemini_five_hour: {percent: 24, resetsAt: 1800000100},
    gemini_week: {percent: 6, resetsAt: 1800000100},
    other_week: {percent: 100, resetsAt: 1800000100},
}}, 'five_hour', now, 'gemini'), 24, 'bar antigravity gemini five_hour');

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

eq(statusText('go', {status: 'error', error: 'login'}), 'Not signed in to OpenCode', 'status login en');
eq(statusText('go', {status: 'error', error: 'missing'}), 'OpenCode is not installed', 'status opencode missing en');
eq(statusText('antigravity', {status: 'error', error: 'missing'}), 'The Antigravity CLI (agy) is not installed', 'status agy missing en');
eq(statusText('antigravity', {status: 'error', error: 'failed'}), 'Could not read from Antigravity', 'status agy failed en');
eq(statusText('claude', {status: 'empty'}), 'No data in the T3 Code logs', 'status claude empty');
eq(statusText('codex', {status: 'empty'}), 'No data in the Codex sessions', 'status codex empty');
setLocale('system', 'tr_TR.UTF-8');
eq(statusText('go', {status: 'error', error: 'sub'}), 'Go aboneliği yok', 'status sub tr');
eq(statusText('go', {status: 'error', error: 'login'}), "OpenCode'da oturum açılmamış", 'status login tr');
eq(statusText('antigravity', {status: 'error', error: 'missing'}), 'Antigravity CLI (agy) kurulu değil', 'status agy missing tr');
eq(statusText('antigravity', {status: 'error', error: 'failed'}), "Antigravity'den okunamadı", 'status agy failed tr');
eq(lastSeen({five_hour: {seenAt: 5}, week: {seenAt: 9}}), 9, 'last seen');

// claude.js parsing
const line1 = claudeLine({
    five_hour: {utilization: 0.16, resetsAt: 1797967800, status: 'allowed'},
    seven_day: {utilization: 0.05, resetsAt: 1798160400, status: 'allowed'},
}, '2026-12-22T14:30:03.088Z');
const parsed1 = parseClaudeLine(line1);
eq(parsed1.five_hour.percent, 16, 'claude five_hour percent');
eq(parsed1.five_hour.resetsAt, 1797967800, 'claude five_hour resetsAt');
eq(parsed1.week.percent, 5, 'claude week percent');
eq(parsed1.week.resetsAt, 1798160400, 'claude week resetsAt');
eq(parsed1.week.seenAt, Date.parse('2026-12-22T14:30:03.088Z'), 'claude seenAt');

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
eq(parseLog(fakeLine + '\n' + line1, CLAUDE).five_hour.percent, 16,
    'escaped fake skipped in log');

// partial first line
const partial = line1.slice(line1.indexOf('"written_at"'));
const parsedPartial = parseLog(partial + '\n' + line1, {...CLAUDE, truncated: true});
eq(parsedPartial.five_hour.percent, 16, 'partial first line ignored');
const truncatedValid = parseLog(
    claudeLine({five_hour: {utilization: 0.9, resetsAt: 1}}, '2026-12-22T14:30:03.088Z') + '\n' + line1,
    {...CLAUDE, truncated: true});
eq(truncatedValid.five_hour.percent, 16, 'dropped first line when truncated');

// only one window in event
const onlyFive = parseClaudeLine(claudeLine(
    {five_hour: {utilization: 0.4, resetsAt: 2000000000}}, '2026-12-22T15:00:00.000Z'));
eq(Object.keys(onlyFive), ['five_hour'], 'only one window returned');
eq(onlyFive.five_hour.percent, 40, 'only one window value');

// newest value per window across events, older does not overwrite
const logText = [
    claudeLine({five_hour: {utilization: 0.2, resetsAt: 2000000000}}, '2026-12-22T14:00:00.000Z'),
    claudeLine({seven_day: {utilization: 0.5, resetsAt: 2000000000}}, '2026-12-22T14:10:00.000Z'),
    claudeLine({five_hour: {utilization: 0.7, resetsAt: 2000000000}}, '2026-12-22T14:20:00.000Z'),
    claudeLine({five_hour: {utilization: 0.1, resetsAt: 2000000000}}, '2026-12-22T13:00:00.000Z'),
].join('\n');
const mergedLog = parseLog(logText, CLAUDE);
eq(mergedLog.five_hour.percent, 70, 'newest five_hour wins');
eq(mergedLog.week.percent, 50, 'newest week wins');

const merged = mergeWindows(
    {five_hour: {percent: 10, seenAt: 100}},
    {five_hour: {percent: 90, seenAt: 50}, week: {percent: 30, seenAt: 120}});
eq(merged.five_hour.percent, 10, 'merge keeps the newer five_hour');
eq(merged.week.percent, 30, 'merge adds a new window');

// expired window counts as 0% used
setLocale('system', 'tr_TR.UTF-8');
eq(barPercent({status: 'ok', windows: {
    five_hour: {percent: 16, resetsAt: 1797967800},
}}, 'five_hour', 1797967801000), 0, 'expired claude window is 0');
eq(formatReset(1797967800, 1797967801000), 'şimdi', 'expired reset text');

// codex.js parsing
function codexLine(rateLimits, timestamp = '2026-12-22T14:00:00.000Z') {
    return JSON.stringify({
        timestamp, type: 'event_msg',
        payload: {type: 'token_count', info: null, rate_limits: rateLimits},
    });
}
const codex = parseCodexLine(codexLine({
    limit_id: 'codex',
    primary: {used_percent: 42.5, window_minutes: 300, resets_at: 1797967800},
    secondary: {used_percent: 7, window_minutes: 10080, resets_at: 1798160400},
}));
eq(codex, {
    five_hour: {percent: 42.5, resetsAt: 1797967800, seenAt: Date.parse('2026-12-22T14:00:00.000Z')},
    week: {percent: 7, resetsAt: 1798160400, seenAt: Date.parse('2026-12-22T14:00:00.000Z')},
}, 'codex both windows');
eq(Object.keys(parseCodexLine(codexLine({
    primary: {used_percent: 1, window_minutes: 10080, resets_at: 1}, secondary: null,
}))), ['week'], 'codex window named by its length');
eq(Object.keys(parseCodexLine(codexLine({
    primary: {used_percent: 1}, secondary: {used_percent: 2},
}))), ['five_hour', 'week'], 'codex windows without a length');
eq(parseCodexLine(codexLine({limit_id: 'codex_other', primary: {used_percent: 99}})), null,
    'codex quota of a single model ignored');
eq(parseCodexLine(codexLine(null)), null, 'codex without limits');
eq(parseLog(`${codexLine({primary: {used_percent: 3}})}\n{"rate_limits": {"prim`, CODEX)
    .five_hour.percent, 3, 'half-written last line ignored');

// opencode.js parsing
const go = parseOpenCodeOutput(JSON.stringify({
    location: {directory: '/tmp'},
    data: {
        go: {
            rolling: {percent: 72, limited: false, resetsAt: 1797967986000},
            weekly: {percent: 36, limited: false, resetsAt: 1798416000000},
            monthly: {percent: 84, limited: false, resetsAt: 1798141817000},
        },
        budgets: [],
    },
}), 5);
eq(go.status, 'ok', 'opencode ok');
eq(go.windows.five_hour, {percent: 72, resetsAt: 1797967986, seenAt: 5}, 'opencode rolling');
eq(go.windows.week.percent, 36, 'opencode weekly');
eq(go.windows.month.percent, 84, 'opencode monthly');
eq(parseOpenCodeOutput('{"data":{"budgets":[]}}', 5).error, 'sub', 'opencode without Go');
eq(parseOpenCodeOutput('{"location":{"directory":"/tmp"},"data":null}', 5).error, 'login', 'opencode not logged in');
eq(parseOpenCodeOutput('{"_tag":"ServiceUnavailableError","message":"x"}\nHTTP 503 Service Unavailable', 5).error, 'failed', 'opencode offline');
eq(parseOpenCodeOutput('{"_tag":"ServiceUnavailableError","message":"x"}', 5).error, 'failed', 'opencode offline without status line');
eq(parseOpenCodeOutput('{"data":{"go":{}}}', 5).error, 'failed', 'opencode without windows');
eq(parseOpenCodeOutput('{"message":"x"}', 5).error, 'failed', 'opencode error reply');
eq(parseOpenCodeOutput('', 5).error, 'failed', 'opencode no output');

// antigravity.js parsing
const agyReply = {
    status: 'SUCCESS',
    command: {name: 'usage', data: {groups: [
        {name: 'Gemini Models', buckets: [
            {id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.94,
                reset_time: '2026-12-29T15:49:52Z'},
            {id: 'gemini-5h', window: '5h', remaining_fraction: 0.76,
                reset_time: '2026-12-22T20:49:52Z'},
        ]},
        {name: 'Claude and GPT models', buckets: [
            {id: '3p-weekly', window: 'weekly', remaining_fraction: 0,
                reset_time: '2026-12-24T18:18:28Z'},
            {id: '3p-5h', window: '5h', disabled: true, remaining_fraction: 1},
        ]},
    ]}},
};
const agy = parseAntigravityOutput(JSON.stringify(agyReply), 5);
eq(agy.status, 'ok', 'antigravity ok');
eq(agy.windows.gemini_five_hour, {
    percent: 24, resetsAt: Math.floor(Date.parse('2026-12-22T20:49:52Z') / 1000), seenAt: 5,
}, 'antigravity gemini five_hour');
eq(agy.windows.gemini_week.percent, 6, 'antigravity gemini week percent');
eq(agy.windows.other_week.percent, 100, 'antigravity other week percent');
eq(agy.windows.other_five_hour, undefined, 'antigravity disabled bucket skipped');
eq(parseAntigravityOutput('', 5).error, 'failed', 'antigravity empty output');
eq(parseAntigravityOutput('error: not logged in', 5).error, 'failed', 'antigravity failure message');
// Group membership comes from the bucket id, not from the display name.
const renamed = JSON.parse(JSON.stringify(agyReply));
renamed.command.data.groups[0].name = 'Group A';
renamed.command.data.groups[1].name = 'Gemini Models';
const renamedParsed = parseAntigravityOutput(JSON.stringify(renamed), 5);
eq(renamedParsed.windows.gemini_week.percent, 6, 'antigravity group by id prefix');
eq(renamedParsed.windows.other_week.percent, 100, 'antigravity other group by id prefix');
eq(parseAntigravityOutput(JSON.stringify({status: 'SUCCESS', command: {data: {groups: []}}}), 5).error,
    'failed', 'antigravity no buckets');

// logs.js on real files, laid out like the Codex session directory
async function scan(params) {
    let source;
    await new Promise(resolve => {
        source = new LogSource({...params, onUpdate: resolve});
        source.refresh();
    });
    source.destroy();
    return source.state;
}
const root = GLib.dir_make_tmp('ai-limits-XXXXXX');
const codexParams = {dir: root, depth: 3, fileRe: /^rollout-.*\.jsonl$/, ...CODEX};
eq((await scan({...codexParams, dir: `${root}/missing`})).status, 'empty', 'missing directory');
eq((await scan(codexParams)).status, 'empty', 'empty directory');
for (const [day, percent] of [['2026/12/21', 10], ['2026/12/22', 20]]) {
    GLib.mkdir_with_parents(`${root}/${day}`, 0o700);
    // The padding puts the value outside the first tail, so that a longer one is read.
    GLib.file_set_contents(`${root}/${day}/rollout-a.jsonl`, [
        codexLine({primary: {used_percent: percent}}, `${day.replaceAll('/', '-')}T10:00:00.000Z`),
        'x'.repeat(600 * 1024), '',
    ].join('\n'));
}
const scanned = await scan(codexParams);
eq(scanned.status, 'ok', 'scan ok');
eq(scanned.windows.five_hour.percent, 20, 'scan takes the newest value');
for (const path of ['2026/12/21/rollout-a.jsonl', '2026/12/22/rollout-a.jsonl',
    '2026/12/21', '2026/12/22', '2026/12', '2026', ''])
    Gio.File.new_for_path(`${root}/${path}`).delete(null);

// command.js: no second run while one is running or while the values are new enough
let answers = 0;
await new Promise(resolve => {
    const source = new CommandSource({
        program: 'sh', dirs: [], args: ['-c', 'sleep 0.3; echo hi; echo noise >&2'],
        parser: text => {
            answers++;
            return {status: 'ok', windows: {}, text};
        },
        onUpdate: () => {
            eq(source.state.text, 'hi\n', 'command output without its warnings');
            source.refresh(60);
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
                source.destroy();
                resolve();
                return GLib.SOURCE_REMOVE;
            });
        },
    });
    source.refresh(0);
    source.refresh(0);
});
eq(answers, 1, 'command runs once');

print(`${passed} passed, ${failed} failed`);
if (failed > 0)
    System.exit(1);
