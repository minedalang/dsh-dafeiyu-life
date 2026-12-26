"""Read overlapping owner diagnostic exports in date order. Never extract or print raw rows."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from itertools import groupby
import json
from pathlib import Path
from zipfile import ZipFile

ZONE = timezone(timedelta(hours=8))
ACTIONS = ('consider_inner_life browse_home search_public_topic inspect_exploration socialize_public '
           'talk_to_owner unavailable verified_write resume_episode skip inspect_creator_space').split()


def counts(rows, field, known):
    values = Counter(row.get(field) if isinstance(row.get(field), str) and row[field] in known
                     else 'other' for row in rows)
    return dict(sorted(values.items()))


def window(values):
    dates = [datetime.fromtimestamp(value / 1000, ZONE) if isinstance(value, (float, int))
             else datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(ZONE) for value in values]
    return [x.isoformat() for x in (min(dates), max(dates))] if dates else []


def audit(paths):
    events, timeline, runs, traces, sessions, calls, transactions = ({} for _ in range(7))
    episodes, intentions = {}, {}
    writes, reads = defaultdict(set), {}
    integrity, coverage = set(), []
    for path in sorted(paths, key=lambda p: p.name):
        sample = {'skillLearningHeads': 0, 'skillLearningIndexes': 0}
        with ZipFile(path) as z:
            for name in z.namelist():
                category = name.partition('/')[0]
                if name.startswith('life-memory/archive/') and name.endswith('.jsonl'):
                    with z.open(name) as stream:
                        for line in stream:
                            row = json.loads(line)
                            events[row['id']] = (row['recordedAt'], row['event']['kind'])
                elif category == 'model-invocations' and name.endswith(('.jsonl', '.jsonl.old')):
                    with z.open(name) as stream:
                        seen = Counter()
                        for line in stream:
                            obj = json.loads(line)
                            key = (name.split('/')[-1].split('.')[0], line.strip())
                            seen[key] += 1
                            calls[key, seen[key]] = obj
                elif name in ('duty.log', 'duty.log.1'):
                    with z.open(name) as stream:
                        for line in stream:
                            if b':matches-recorded-shipped' in line:
                                integrity.add(line.strip())
                elif name.endswith('.json'):
                    if category == 'life-agent-events':
                        for r in json.loads(z.read(name))['timeline']:
                            timeline[name, r['at']] = r
                    elif category == 'life-decision-traces':
                        r = json.loads(z.read(name))
                        traces[name, r['id']] = r
                    elif category == 'life-episode-sessions':
                        seen = Counter()
                        for r in json.loads(z.read(name))['events']:
                            key = (name, r['at'], r['type'], r.get('action'))
                            seen[key] += 1
                            sessions[key, seen[key]] = r
                    elif category in ('life-episodes', 'life-opportunities'):
                        dest, field = (episodes, 'episodes') if category == 'life-episodes' else (intentions, 'intentions')
                        for r in json.loads(z.read(name))[field]:
                            dest[name, r['id']] = r
                    elif category in ('outbound-action-executions', 'read-action-executions'):
                        r = json.loads(z.read(name))
                        if category == 'read-action-executions':
                            # Repeated reads of the same target reuse its lock ID. Count receipt files.
                            reads[name] = r
                        else:
                            writes[r['scopeHash'], r['id']].add(r['state'])
                    elif category == 'social-send-transactions':
                        r = json.loads(z.read(name))
                        transactions[name, r['id']] = r
                    elif name == 'life-memory/candidates.json':
                        d = json.loads(z.read(name))
                        for r in d['runs']:
                            runs[r['at'], r.get('domain')] = r
                        sample['candidates'] = counts(d['candidates'], 'status', ['reviewed','reflected','pending'])
                    elif category == 'local-workbench' and name.endswith('/index.json'):
                        sample['skillLearningHeads'] += len(json.loads(z.read(name)).get('study', {}).get('projects', []))
                        sample['skillLearningIndexes'] += 1
                    elif name == '_diagnostics/instant-thought-text-evidence.json':
                        d = json.loads(z.read(name))
                        # Aggregate only. This CLI never prints original private text or reference IDs.
                        if isinstance(d, dict):
                            sample['instantThoughtTextCoverage'] = {k:d[k] for k in
                                ('availableRows','observedTraceRefs','matchedTraceRefs') if type(d.get(k)) is int}
                            if d.get('sourceState') in ('present','missing','unsafe-or-unreadable','python-helper-unavailable'):
                                sample['instantThoughtTextCoverage']['sourceState'] = d['sourceState']
                    elif name == '_diagnostics/life-continuity-diagnostics.json':
                        d = json.loads(z.read(name))
                        for field in ('traceFiles', 'retainedThoughtRows'):
                            if type(d.get(field)) is int:
                                sample[field] = d[field]
                        links = d.get('thoughtChoiceLinkOccurrences', {})
                        sample['thoughtLinks'] = {k: links.get(k) for k in
                            ('instant','instant/receipt-recorded','instant/receipt-not-recorded',
                             'retained','retained/receipt-recorded','retained/receipt-not-recorded')
                            if type(links.get(k)) is int}
                        work = d.get('skillLearningHeadCoverage', d.get('workbenchHeadCoverage'))
                        if isinstance(work, dict):
                            sample['projectCoverage'] = {k:work[k] for k in
                                ('listed','readable','unreadable','unreadableScopes','sessionSuggestions',
                                 'pendingReview','textReferences','storedOwnerImages',
                                 'missingOwnerImages','accepted','deferred','declined') if type(work.get(k)) is int}
                    elif name == 'main-session-memory.json':
                        d = json.loads(z.read(name))
                        sample['history'] = len(d['history'])
                        sample['queue'] = len(d['queue'])
                        sample['ownerAttempts'] = counts(d.get('ownerChatAttempts', []), 'status', ['queued','confirmed','unknown'])
            coverage.append(sample)

    longest = defaultdict(int)
    # Gaps between snapshots are unknown. These are adjacent visible rows, not continuous time.
    for source in {key[0] for key in timeline}:
        rows = sorted((v for (s, _), v in timeline.items() if s == source), key=lambda x:x['at'])
        for action, group in groupby(rows, key=lambda x:x['action']):
            if action in ACTIONS:
                longest[action] = max(longest[action], sum(1 for _ in group))
    write_status = Counter('platform-confirmed' if 'platform-confirmed' in states else
                           'no-terminal-observed' if states == {'executing'} else 'other'
                           for states in writes.values())
    failed = [x for x in calls.values() if x.get('result') == 'failed']
    return {
        'snapshots': coverage, 'archiveEvents': len(events),
        'archiveWindow': window(x[0] for x in events.values()),
        'kinds': counts(({'kind': x[1]} for x in events.values()), 'kind',
                        'watch action comment social social-reply social-decision experience private-social'.split()),
        'timeline': len(timeline), 'timelineWindow': window(r['at'] for r in timeline.values()),
        'actions': counts(timeline.values(), 'action', ACTIONS),
        'maxAdjacentVisible': dict(sorted(longest.items())),
        'failedTimelineRows': sum(r.get('failed') is True for r in timeline.values()),
        'continuedTimelineRows': sum(r.get('continued') is True for r in timeline.values()),
        'episodeKinds': counts(episodes.values(), 'kind', ['exploration','reflection','video','social']),
        'episodeLastObserved': counts(episodes.values(), 'status', ['active','completed']),
        'intentionLastObserved': counts(intentions.values(), 'status', ['inspected','ready','review']),
        'writeExecutions': dict(sorted(write_status.items())),
        'readRecords': counts(reads.values(), 'state', ['executing','tool-returned','tool-rejected','call-failed-or-unverified']),
        'episodeEvents': counts(sessions.values(), 'type', ['result','decision','opening']),
        'traceWindow': window(r['at'] for r in traces.values()),
        'traces': counts(traces.values(), 'state', ['finished','running']),
        'truncatedTraces': sum(r.get('detailTruncated') is True for r in traces.values()),
        'modelInvocations': len(calls), 'modelFailures': len(failed),
        'modelFailureScenes': counts(failed, 'scene', ['behaviorDecision','reflection','interaction','video-summary']),
        'reflectionWindow': window(r['at'] for r in runs.values()),
        'reflection': counts(runs.values(), 'diagnosis', ['model-no-insight','technical-failure','master-paused',
                            'session-integration-paused','created','quality-rejected','not-committed']),
        'pausedErrors': sum(r.get('status') == 'error' and r.get('error') == '大肥鱼已暂停，不生成互动回复'
                            for r in runs.values()),
        'newInsights': sum(r.get('created', 0) for r in runs.values()),
        'socialReceipts': counts(transactions.values(), 'state', ['confirmed','uncertain','reviewed-not-sent']),
        'recordedShippedMismatchLines': len(integrity)
    }


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('folder', type=Path, nargs='?', default=Path(__file__).parent)
    files = list(cli.parse_args().folder.glob('bili-duty-logs-*.zip'))
    if not files:
        cli.error('No diagnostic ZIPs found')
    print(json.dumps(audit(files), indent=2, ensure_ascii=False))
