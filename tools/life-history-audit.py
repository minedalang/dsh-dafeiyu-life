"""Read overlapping owner diagnostic exports in date order. Never extract or print raw rows."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from io import BytesIO
from itertools import groupby
import json
import hashlib
import sqlite3
import re
import unicodedata
from pathlib import Path
from zipfile import ZipFile, BadZipFile

ZONE = timezone(timedelta(hours=8))
ACTIONS = ('consider_inner_life browse_home search_public_topic inspect_exploration socialize_public '
           'talk_to_owner unavailable verified_write resume_episode skip inspect_creator_space').split()

STUDY_CODES = ('study-window/invitation-expanded','study-window/offered','study-window/unavailable','study-window/recognition-only',
                                      'study-decision/accept','study-decision/adjust','study-decision/defer','study-decision/decline',
                                      'study-decision/interrupted','study-decision/not-saved',
                                      'study-decision/decision-id','study-decision/decision-fields','study-decision/decision-format','study-decision/decision-attempt','study-decision/decision-material','study-decision/decision-state',
                                      'local-practice/invalid','local-practice/conflict','local-practice/capacity','study-entry/prepare','study-entry/research',
                                      'study-memory/created','study-memory/duplicate','study-memory/unavailable','study-memory/not-saved','study-memory/not-attempted',
                                      'study-entry/reframe','study-entry/rethink','study-entry/learn','study-entry/suggest','study-entry/merge','study-entry/planSkill','study-entry/linkIdea','study-entry/confirmCard','study-entry/dismissCard','study-entry/reconsider','study-entry/setTrack','study-entry/promote','study-entry/recall','study-entry/shelve','study-entry/resume',
                                      'local-practice/no-draft','local-practice/saved','local-practice/not-saved','local-practice/interrupted',
                                      'local-practice/unchanged','local-practice/review-existing','local-practice/considering')

STUDY_CODES += tuple('study-cognition/'+task+'-'+status for task in ('recognize','verifyRecognition','locate')
                     for status in ('empty','unavailable','busy','deferred','declined','private'))
STUDY_CODES += tuple('study-progress/'+origin+'/'+step for origin in ('self','owner','invitation')
                    for step in ('suggest','first','practice','revision','research','recall','prepare','shelve','resume','decision'))
STUDY_CODES += tuple('study-'+kind+'/'+code for kind,codes in (
    ('request','open read write edit bash pwsh shell'),
    ('tool','open read write edit bash pwsh shell'),
    ('cognition','hint-saved hint-parked hint-duplicate hint-full hint-unknown offered not-delivered unavailable input-used input-failed recognize-received verifyRecognition-received locate-received'),
    ('motivation','offered researchRevisits unsorted pendingSkills readySkills revisits portraits videoTopics roleLeads discovery frameReview'),
    ('coverage','classification organized sortingOnly menuPending menuDeferred menuReady menuPracticed menuResearch menuOther skillShown skillWaiting researchShown researchWaiting detailWaiting sameDay native-host native-isolated cognition-input role unpracticed revisit revisitWaiting collect watch classificationWaiting invitationWaiting discovery quiz frameReview native-offered native-files native-pending native-hint native-connect'),
    ('window','budget-unavailable ledger-busy life-menu continuation-menu no-study-draft interrupted'),
    ('in-life','no-card budget-omitted offered proposed conflict interrupted invalid not-saved decided practiced shelved work-saved'),
    ('outcome','work-saved located capture-only cross-day-practice cross-day-revision method-transfer check-transfer note-passed note-retry work-passed work-retry file-passed file-retry file-rechecked file-transfer file-unchecked shelf-later shelf-shelved shelf-dismissed'),
    ('direction','picked-skill picked-research track-needed inquiry-needed evidence-needed organize focused proposed other life-focused continuation-focused browse picked opened related-offered related-picked compact pick-invalid pick-stale'),('thought','settled pending invalidated unavailable recovered'),
    ('composition','advance complete waiting preview cancelled not-saved selected no-match paused abandoned image-draft image-ready image-revise image-saved image-retained pixels-draft pixels-ready pixels-revise pixels-saved pixels-retained plot-saved plot-adapted plot-retired art-saved art-existing art-unavailable python-draft python-offline python-limit python-error python-invalid-output python-ran python-matched python-mismatch python-kept python-reviewed python-retired workspace-saved workspace-existing workspace-unavailable native-ready native-received native-cancelled native-program-error native-tool-error native-timeout native-unverified native-withheld native-host-error native-host-unavailable native-workspace-unavailable native-boundary-changed native-no-native-tools native-session-busy native-session-conflict native-busy'),
    ('processing','invalid-compute invalid-pixels saved unchanged preview cancelled unverified mismatch shape integer capacity empty private'),
    ('lookup','busy full duplicate received empty unavailable deferred declined private')) for code in codes.split())


STUDY_CODES += tuple('study-processing/compute-'+result
                     for result in 'preview saved unchanged integer shape capacity unverified mismatch private empty'.split())
STUDY_CODES += tuple('study-selection/'+op+'-'+result
                     for op in 'native reframe rethink classification role source revisit portrait collect watch inspect draw locate recognize verifyRecognition'.split()
                     for result in ('saved','not-saved'))
STUDY_CODES += tuple('study-outcome/'+provider+'-'+status
                     for provider in 'bili subtitle watch collect observe draw critique prepare privateReference public'.split()
                     for status in 'busy full duplicate received empty unavailable deferred declined private'.split())


def archived_traces(z, sample):
    """Read the matching scope archive only, never extract files or recurse."""
    # Same 2 MiB per journal as the runtime log ceiling. The historical zip
    # is optional. Report missing coverage rather than discarding live data.
    limit = 2 * 1024 * 1024
    for info in z.infolist():
        match = re.fullmatch(r'life-decision-traces/([a-f0-9]{24})/\1\.zip',info.filename)
        if not match:
            continue
        try:
            if info.file_size > 60 * limit:
                raise ValueError
            with ZipFile(BytesIO(z.read(info))) as archive:
                if sum(x.file_size for x in archive.infolist()) > 60 * limit:
                    raise ValueError
                for item in archive.infolist():
                    try:
                        if item.file_size > limit or not re.fullmatch(r'[0-9a-f-]{36}\.json',item.filename):
                            raise ValueError
                        row = json.loads(archive.read(item))
                        if (not isinstance(row,dict) or row.get('id') != item.filename[:-5]
                                or type(row.get('at')) is not int or not 0 < row['at'] < 253402214400000
                                or not isinstance(row.get('steps'),list)):
                            raise ValueError
                        yield 'life-decision-traces/'+match[1]+'/'+item.filename,row
                    except (BadZipFile,RuntimeError,ValueError,RecursionError):
                        sample['invalidArchivedTraces'] = sample.get('invalidArchivedTraces',0)+1
        except (BadZipFile,RuntimeError,ValueError,RecursionError):
            sample['unreadableTraceArchives'] = sample.get('unreadableTraceArchives',0)+1


def trace_version(row):
    version = row.get('pluginVersion')
    if not isinstance(version,str) or len(version)>48 or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+(?:-(?:dev|rc)\.[0-9]+)?',version):
        return 'unknown'
    return version


def trace_version_coverage(traces):
    # The boot/export version is not proof of the version that made a choice.
    # Count even traces with no retained model-input. Report missing detail
    # separately, with both event totals and distinct affected runs.
    groups=defaultdict(list)
    for trace in traces:
        groups[trace_version(trace)].append(trace)
    result={}
    for version,rows in sorted(groups.items()):
        events,affected=Counter(),Counter()
        for row in rows:
            if any(s.get('type')=='blocked' and s.get('code')=='planner-ledger-busy' for s in trace_steps(row)):
                affected['blocked/planner-ledger-busy']+=1
            if any(s.get('type')=='model-input' for s in trace_steps(row)):
                affected['model-input']+=1
            codes=Counter(study_code(step) for step in trace_steps(row) if step.get('type')=='context-evidence')
            codes=Counter({k:v for k,v in codes.items() if k in STUDY_CODES or k in THOUGHT_CODES})
            events.update(codes)
            affected.update(codes.keys())
        # No inferred motivation. A truncated or unfinished trace is
        # insufficient evidence even if no proposal was retained.
        inline=Counter()
        for row in rows:
            seen={step.get('code') for step in trace_steps(row)
                  if step.get('type')=='context-evidence' and step.get('kind')=='study-in-life'
                  and isinstance(step.get('code'),str)}
            if 'offered' not in seen:continue
            if seen & {'decided','shelved','practiced'}:inline['withReceipt']+=1
            elif seen & {'interrupted','not-saved','conflict','invalid'}:inline['withIssue']+=1
            elif row.get('detailTruncated') is True or row.get('state')!='finished':inline['incomplete']+=1
            elif 'proposed' in seen:inline['proposalWithoutReceipt']+=1
            else:inline['noProposalObserved']+=1
        result[version]={'traces':len(rows),'states':counts(rows,'state',['finished','running']),
            **({'inlineStudyByTrace':dict(sorted(inline.items()))} if inline else {}),
            'detailTruncated':sum(row.get('detailTruncated') is True for row in rows),
            'events':dict(sorted(events.items())), 'affectedTraces':dict(sorted(affected.items()))}
    return result


def daily_continuity(traces):
    """Aggregate events and affected traces independently. Never emit identifiers."""
    days = defaultdict(lambda: defaultdict(list))
    scopes = {}
    undated = 0
    for name,row in traces:
        scope = name.rsplit('/',1)[0]
        ordinal = scopes.setdefault(scope,len(scopes)+1)
        version = trace_version(row)
        for step in trace_steps(row):
            stamp = step.get('at')
            if type(stamp) is not int or not 0 < stamp < 253402214400000:
                undated += 1
                continue
            day = datetime.fromtimestamp(stamp/1000,ZONE).date().isoformat()
            days[day,ordinal,version][row['id']].append(step)
    report = []
    for (day,ordinal,version),groups in sorted(days.items()):
        events,affected = Counter(),Counter()
        for steps in groups.values():
            observed = Counter()
            for step in steps:
                if step.get('type')!='context-evidence':
                    continue
                code = study_code(step)
                if code in STUDY_CODES or code in THOUGHT_CODES:
                    observed[code] += 1
            events.update(observed)
            affected.update(observed.keys())
        report.append(dict(day=day,scope=ordinal,version=version,traces=len(groups),
                           events=dict(events),affectedTraces=dict(affected)))
    return {'daysUTC8':report,'undatedSteps':undated}


THOUGHT_CODES = frozenset(kind+'/'+code for kind,codes in (
    ('instant-thought','accepted released not-proposed-carried format-rejected'),
    ('instant-thought-relation','origin-offered reference-rejected'),
    ('thought-save-choice','current earlier conflict unavailable'),
    ('retained-thoughts','offered offered-empty not-delivered recorded not-proposed empty-updates reference-changed scope-changed scope-or-format-rejected format-rejected storage-busy storage-unavailable write-rejected write-outcome-unknown'),
    ('retained-thought-lifecycle','retained revised released')) for code in codes.split())


def trace_steps(trace):
    # The v1 tail contains only events after the detail cap. choiceSummary
    # overlaps both and cannot supply missing dates or extra receipts.
    for field in (('steps','continuityTail') if trace.get('flowVersion')==1 else ('steps',)):
        rows=trace.get(field)
        if isinstance(rows,list):
            yield from (s for s in rows if isinstance(s,dict))


def study_code(step):
    name=str(step.get('kind'))+'/'
    if name=='study-progress/':
        name+=str(step.get('origin'))+'/'
    return name+str(step.get('code'))


def study_paths(rows, inside):
    # Count traces, not summed model calls. A later event is temporal
    # evidence only, not attribution or a claim that a model learned.
    gates = {'motivation': ('study-motivation/offered', 'study-direction/focused'),
             'life': ('study-window/life-menu', 'study-direction/life-focused'),
             'continuation': ('study-window/continuation-menu', 'study-direction/continuation-focused')}
    paths = {k: dict(offered=0, focused=0, details=0, practiced=0) for k in gates}
    focus = Counter()
    direct = Counter()
    browse = Counter()
    for row in rows:
        seen = {}
        inline = set()
        reached = set()
        stage = None
        for step in trace_steps(row):
            if not inside(step.get('at')):
                continue
            if step.get('action') == 'focus_video' and step.get('type') == 'blocked':
                status = step.get('visualStatus')
                focus[status if status in ('vision_incomplete','vision_unavailable','analyzed','cached','no_frames') else 'unknown'] += 1
            if step.get('type') != 'context-evidence':
                continue
            code = study_code(step)
            # Direct receipts carry their own provenance. Never assign a later
            # focused attempt or work to a previous inline suggestion.
            if code in STUDY_CODES and code.startswith('study-in-life/'):
                inline.add(step['code'])
            if code == 'study-direction/browse':
                stage = 'offered'
            elif code == 'study-direction/picked' and stage == 'offered':
                stage = 'picked'
            elif code == 'study-direction/opened' and stage == 'picked':
                stage = 'opened'
            elif code in ('study-direction/pick-invalid', 'study-direction/pick-stale',
                          'study-direction/other', 'study-motivation/offered'):
                stage = None
            if stage:
                reached.add(stage)
            for key, (offer, choice) in gates.items():
                path_stage = seen.get(key)
                if code == offer and not path_stage:
                    seen[key] = 'offered'
                elif code == choice and path_stage == 'offered':
                    seen[key] = 'focused'
                elif path_stage == 'focused' and code in ('study-window/offered','study-window/invitation-expanded'):
                    seen[key] = 'details'
                elif path_stage == 'details' and code in ('study-progress/'+origin+'/'+action for origin in ('self','owner','invitation') for action in ('first','practice','revision')):
                    seen[key] = 'practiced'
        direct.update(inline)
        browse.update(reached)
        for key, stage in seen.items():
            for name in paths[key]:
                paths[key][name] += 1
                if name == stage:
                    break
    result = {'studyTracePaths': {k:v for k,v in paths.items() if v['offered']}, 'focusBlockedStatus': dict(focus)}
    if browse:
        result['privateBrowseTraces'] = dict(sorted(browse.items()))
    if direct:
        result['inlineStudyTraces'] = dict(sorted(direct.items()))
    return result


def usage_evidence(row):
    """Classify one admitted host row. A failed call may still have a real report."""
    if row.get('tokenUsage')=='host-reported':
        tokens=row.get('totalTokens')
        return 'reported' if type(tokens) is int and 0<=tokens<2**53 else 'malformed-report'
    gap=row.get('usageGap')
    if row.get('tokenUsage')=='not-reported' and gap in ('no-callback','absent','invalid'):
        return gap
    return 'unclassified'


def usage_reconciliation(scene_rows):
    # A single partition of admitted calls. No model, scope, prompt or raw error
    # becomes a bucket label. Missing historical reasons stay unknown.
    result={}
    for scene,rows in sorted(scene_rows.items()):
        buckets=defaultdict(Counter)
        for row in rows:
            if row.get('coverage')!='host-model-call' or row.get('admitted') is not True:
                continue
            outcome=row.get('result')
            bucket=outcome if outcome in ('completed','failed') else 'unknown'
            buckets[bucket][usage_evidence(row)]+=1
        if buckets:
            result[scene]={key:dict(sorted(values.items())) for key,values in sorted(buckets.items())}
    return result


def usage_coverage(rows):
    valid=[r for r in rows if r.get('coverage')=='host-model-call']
    admitted=[r for r in valid if r.get('admitted') is True]
    reports=[r for r in admitted if usage_evidence(r)=='reported']
    # Only explicit, non-billable diagnostics. Historical records remain unclassified.
    gaps=Counter(reason for r in admitted if (reason:=usage_evidence(r)) in ('no-callback','absent','invalid'))
    denied=sum(r.get('admitted') is False for r in valid)
    return {'records':len(rows),'admitted':len(admitted),'notAdmitted':denied,
            'unknownAdmission':len(rows)-len(admitted)-denied,
            'admittedWithoutUsage':len(admitted)-len(reports),'reports':len(reports),
            **({'usageGaps':dict(sorted(gaps.items()))} if gaps else {}),
            'tokens':sum(r['totalTokens'] for r in reports) if reports else None,
            'failedWithUsage':sum(r.get('result')=='failed' for r in reports)}


def model_time(row):
    try:
        value=datetime.fromisoformat(row['at'].replace('Z','+00:00'))
        if value.tzinfo:return value.timestamp()*1000
    except (KeyError,TypeError,AttributeError,OverflowError,ValueError):
        pass
    return None


def verify_exported_heads(z, name, members, summary, evidence=None):
    """Check the ZIP copy independently of the exporter-side coverage report."""
    def checked(path,limit,digest=None):
        if members[path]!=1 or z.getinfo(path).file_size>limit:raise ValueError
        raw=z.read(path)
        if digest and hashlib.sha256(raw).hexdigest()!=digest:raise ValueError
        return json.loads(raw)
    errors=(ValueError,KeyError,TypeError,AttributeError,RecursionError,BadZipFile,RuntimeError)
    try:
        _,scope,_=name.split('/')
        if not re.fullmatch('[a-f0-9]{16}',scope):raise ValueError
        index=checked(name,32768)
        heads=index.get('study',{}).get('projects',[])
        if index.get('scope')!=scope or not isinstance(heads,list) or len(heads)>128:raise ValueError
    except errors:
        summary['invalidIndexes']+=1
        return 0
    seen=set()
    for head in heads:
        try:
            ident,digest=head['id'],head['head']
            if type(ident)!=int or not 0<ident<2**53 or ident in seen or not re.fullmatch('[a-f0-9]{64}',digest):raise ValueError
            seen.add(ident)
            base=f'local-workbench/{scope}/'
            paths=[p for p in (base+digest+'.json',base+f'projects/{ident}/{digest}.json') if members[p]]
            if not paths:
                summary['missing']+=1
                continue
            if len(paths)!=1:raise ValueError
            row=checked(paths[0],98304,digest)
            if row.get('scope')!=scope or type(row.get('id'))!=int or row['id']!=ident:raise ValueError
            summary['verified']+=1
            if evidence is not None:
                evidence['readable']+=1
                evidence['selfProjects']+=int(row.get('origin')=='self')
                step=row.get('step') if isinstance(row.get('step'),dict) else {}
                progress=row.get('progress') if isinstance(row.get('progress'),dict) else {}
                evidence['practiced']+=int(bool(step))
                attempts=progress.get('attempts')
                if type(attempts) is int and 0<=attempts<2**53:
                    evidence['attempts']+=max(attempts,int(bool(step)))
                elif step:
                    evidence['attempts']+=1
                    evidence['missingProgress']+=1
                revisions=progress.get('revisions')
                if type(revisions) is int and 0<=revisions<2**53:evidence['revisions']+=revisions
                evidence['withWork']+=int(bool(row.get('artifact')))
                evidence['withMethod']+=int(bool(step.get('method') or row.get('routine') or row.get('processingMethod')))
                evidence['withReview']+=int(bool(step.get('review')))
                run=row.get('processingRun') if isinstance(row.get('processingRun'),dict) else {}
                source=run.get('from') if isinstance(run.get('from'),dict) else {}
                evidence['transferred']+=int(bool(step.get('transfer') or row.get('transferReview') or
                    run.get('outcome')=='saved' and type(source.get('id')) is int and source['id']!=ident))
                evidence['withRecognition']+=int(bool(row.get('recognition')))
        except errors:
            summary['invalid']+=1
    return len(heads)


def culture_receipt(line):
    # A source's noted_at is its observation time. Only dated, structured
    # settlement receipts can put a supplement in a particular boot window.
    if len(line)>512 or '跨视频认知：提供线索'.encode() not in line:return None
    match=re.fullmatch(r'(\S+) +跨视频认知：提供线索 (\d{1,3}) 条，提议 (\d) 项，通过初检 (\d) 项，结算线索 (\d{1,3}) 条，新建 (\d) 项，修订 (\d) 项，补源 (\d) 项(?:，补入来源 (\d{1,3}) 条)?。',line.decode('utf8','replace').strip())
    if not match:return None
    at=model_time({'at':match[1]})
    if at is None:return None
    offered,proposed,valid,reviewed,created,revised,extra=map(int,match.groups()[1:8])
    added=int(match[9]) if match[9] is not None else None
    if not (created+revised+extra<=valid<=proposed<=3 and reviewed<=offered<=35):return None
    if added is not None and not (extra<=added<=reviewed and bool(extra)==bool(added)):return None
    return at,(offered,proposed,valid,reviewed,created,revised,extra,added)


def culture_window(rows,inside):
    visible=[v for at,v in rows if inside(at)]
    if not visible:return {}
    names=('offered','proposed','validated','reviewed','created','revised','supplemented')
    return {'cultureReceipts':{'runs':len(visible),**{key:sum(v[i] for v in visible) for i,key in enumerate(names)},
             'supplementSources':sum(v[-1] for v in visible) if all(v[-1] is not None for v in visible) else None}}


def scoped_windows(starts, version_since, traces, calls, runs, captured, receipts=()):
    # Group only within one export. Scope keys never leave memory. Reflection
    # rows without a provable account are kept separate from trace scopes.
    boots=sorted({stamp for stamp,_ in starts if stamp>=version_since})
    result=[]
    for i,start in enumerate(boots):
        lo=start.timestamp()*1000
        end=boots[i+1] if i+1<len(boots) else None
        hi=end.timestamp()*1000 if end else float('inf')
        def inside(at):
            return type(at) in (int,float) and lo<=at<hi and (captured is None or at<=captured)
        groups=defaultdict(list)
        for name,row in traces:
            path=name.split('/')
            if len(path)==3 and re.fullmatch('[0-9a-f]{24}',path[1]):
                groups[path[1]].append(row)
        per_scope=[]
        for ordinal,scope in enumerate(sorted(set(groups)|set(calls)),1):
            rows=groups[scope]
            active=[r for r in rows if inside(r.get('at'))]
            steps=[step for r in rows for step in trace_steps(r) if inside(step.get('at'))]
            journal=[row for row in calls.get(scope,[]) if inside(model_time(row))]
            if not (active or steps or journal):continue
            observed=Counter(study_code(s) for s in steps if study_code(s) in STUDY_CODES)
            lifecycle=[s for s in steps if s.get('kind')=='retained-thought-lifecycle']
            offers=[s for s in steps if s.get('kind')=='retained-thoughts']
            choices=[s for s in steps if s.get('type')=='model-choice' and s.get('code')=='valid']
            per_scope.append({'scope':ordinal,**study_paths(rows,inside),
                'started':len(active),'detailTruncated':sum(t.get('detailTruncated') is True for t in active),
                'tailTruncated':sum(t.get('continuityTailTruncated') is True for t in active),
                'visibleSteps':len(steps),'validChoices':len(choices),
                'choiceLinks':counts(choices,'thoughtLink',['instant','retained','not-proposed','reference-rejected']),
                'focus':focus_steps([{'steps':steps}]),
                'retainedEvidence':counts(offers,'code',['offered','offered-empty','not-delivered','recorded',
                   'not-proposed','empty-updates','reference-changed','scope-changed','write-outcome-unknown']),
                'thoughtChanges':counts(lifecycle,'code',['retained','revised','released']),
                'actionsStarted':sum(s.get('type')=='action-start' for s in steps),
                'actionResults':sum(s.get('type')=='action-result' for s in steps),
                'studyWindows':{key:window(s['at'] for s in steps if study_code(s)==key)
                                for key in ('study-entry/learn','study-entry/suggest','study-window/offered',
                                            'study-window/invitation-expanded','local-practice/no-draft') if observed[key]},
                'study':dict(sorted(observed.items())),'usage':usage_coverage(journal)})
        result.append({'start':start.isoformat(),'nextStart':end.isoformat() if end else None,
            'scopes':per_scope,**culture_window(receipts,inside),'unscopedReflectionRuns':sum(inside(r.get('at')) and not r.get('associationOnly') for r in runs)})
    return result


def paused_preflight(paused):
    # An old error message alone is not a receipt for a pre-dispatch pause.
    stages=counts(paused,'lastFailureStage',['evidence','model','validation','storage'])
    return {'paused':len(paused),'failureStage':stages,
            'legacyPauseMessageOnly':sum(r.get('lastFailureStage') is None and
                r.get('lastError')=='大肥鱼已暂停，不生成互动回复' for r in paused),
            'retryCounts':dict(sorted(Counter(str(n) if type(n) is int and 0<=n<=5 else 'unknown'
                for n in (r.get('retryCount') for r in paused)).items())),
            'zeroRetryTimestamp':sum(type(r.get('nextRetryAt')) is int and r['nextRetryAt']==0 for r in paused),
            'alreadyRearmed':sum(r.get('recoveryRearmed') is True for r in paused),
            'currentAuthority':'unverified','dispatchOutcome':'unverified'}


def counts(rows, field, known):
    values = Counter(row.get(field) if isinstance(row.get(field), str) and row[field] in known
                     else 'other' for row in rows)
    return dict(sorted(values.items()))


def window(values):
    dates = [datetime.fromtimestamp(value / 1000, ZONE) if isinstance(value, (float, int))
             else datetime.fromisoformat(value.replace('Z', '+00:00')).astimezone(ZONE) for value in values]
    return [x.isoformat() for x in (min(dates), max(dates))] if dates else []


def thought_text_stats(rows):
    # Per-export only. Never reconstruct omitted rows from an older export.
    texts, days, phases = [], set(), []
    for row in rows if isinstance(rows, list) else ():
        if not isinstance(row, dict) or not isinstance(row.get('text'), str) or not row['text'].strip():
            continue
        texts.append(row['text'])
        phases.append(row)
        stamp = row.get('at')
        if type(stamp) is int and 0 < stamp < 253402214400000:
            days.add(datetime.fromtimestamp(stamp / 1000, ZONE).date())
    return {'readable': len(texts), 'extraExactCopies': len(texts) - len(set(texts)),
            'daysUTC8': len(days), 'phases': counts(phases, 'phase',
                ['choice', 'motivation', 'solitude', 'episode-choice', 'experience'])}


def focus_steps(traces):
    # Only retained detail rows. The compact rollup overlaps these steps.
    rows = [step for trace in traces for step in trace_steps(trace)
            if isinstance(step, dict) and step.get('kind') == 'instant-thought']
    carries = [r for r in rows if r.get('code') == 'not-proposed-carried']
    kept = sum(r.get('reason') == 'focus-kept' for r in carries)
    released = [r for r in rows if r.get('code') == 'released']
    accepted = [r for r in rows if r.get('code') == 'accepted']
    return {'explicitKeep': kept, 'carryWithoutKeepMarker': len(carries) - kept,
            'released': len(released),
            'notRenewed': sum(r.get('reason') == 'focus-not-renewed' for r in released),
            'accepted': len(accepted),
            'linkedToEarlierFocus': sum(bool(r.get('semanticEarlierRef') or r.get('semanticInstantRef'))
                                        for r in accepted)}


def culture_counts(z, since, version_since=None, captured=None):
    # Query a bounded in-memory copy. No DB paths, expressions, BVs or titles
    # from the snapshot are interpolated into SQL or returned to the report.
    name = 'meme-memory.sqlite3'
    if name not in z.namelist() or not hasattr(sqlite3.Connection, 'deserialize'):
        return None
    if z.getinfo(name).file_size > 32 * 1024 * 1024:
        return {'readable': False}
    db = sqlite3.connect(':memory:')
    try:
        db.deserialize(z.read(name))
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('PRAGMA query_only=ON')
        budget = iter(range(2000))
        db.set_progress_handler(lambda: next(budget, None) is None, 1000)
        out = {'readable': True, 'pending': db.execute(
            "SELECT count(*) FROM meme_observations WHERE status='pending'").fetchone()[0]}
        # Raw pending cohort only: numbers, never names, BVs or evidence.
        grouped=defaultdict(set)
        for name,bv in db.execute("SELECT name,bvid FROM meme_observations WHERE status='pending'"):
            grouped[unicodedata.normalize('NFKC',str(name)).strip().casefold()].add(bv)
        out['parkedTitles']=db.execute("SELECT count(*) FROM meme_observations WHERE status='parked-title'").fetchone()[0]
        out['rawPendingGroups']=len(grouped)
        out['rawSingleVideoGroups']=sum(len(v)==1 for v in grouped.values())
        out['rawDuplicateNameVideoRows']=out['pending']-sum(len(v) for v in grouped.values())
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meme_learning_history'").fetchone():
            out['retainedRevisions']=db.execute("SELECT count(*) FROM meme_learning_history WHERE action='revise'").fetchone()[0]
            out['retainedMerges']=db.execute("SELECT count(*) FROM meme_learning_history WHERE action='merge'").fetchone()[0]
        for start,suffix in ((since,'SinceStart'),(version_since,'SinceVersionStart')):
            if not start:continue
            for field, table, stamp in [('observations','meme_observations','created_at'),
                                         ('entries','memes','created_at'),
                                         ('sourceDates','meme_sources','noted_at')]:
                # noted_at is the source's original date, not necessarily its commit date.
                out[field+suffix] = db.execute(f'SELECT count(*) FROM {table} WHERE julianday({stamp}) >= julianday(?) '
                                        f"AND (? IS NULL OR julianday({stamp}) <= julianday(? / 1000.0, 'unixepoch'))",
                                        (start.isoformat(),captured,captured)).fetchone()[0]
        return out
    except (sqlite3.Error, ValueError):
        return {'readable': False}
    finally:
        db.close()


def reflection_since(runs, since, captured=None):
    recent=[r for r in runs if type(r.get('at')) in (int,float)
            and r['at']>=since.timestamp()*1000 and (captured is None or r['at']<=captured) and not r.get('associationOnly')]
    result={'runs':len(recent),'noProposal':sum(r.get('diagnosis')=='model-no-insight' for r in recent),
            'technicalFailures':sum(r.get('diagnosis')=='technical-failure' for r in recent)}
    for field in ('modelInput','memoryProposed','qualityAccepted','created','detailRecallOffered',
                  'detailRecallCalls','detailRecallDelivered','comparisonGroups','recoveryRearmed'):
        if recent and all(type(r.get(field)) is int for r in recent):
            result[field]=sum(r[field] for r in recent)
    return result


def retained_study_since(traces, since, captured=None):
    # Do not reconstruct older steps from summary totals. Only exact retained
    # step dates, within the observed same-version sequence, are attributable.
    result=Counter()
    for trace in traces:
        for step in trace_steps(trace):
            if not isinstance(step,dict) or type(step.get('at')) not in (int,float):continue
            if step['at']<since.timestamp()*1000 or (captured is not None and step['at']>captured):continue
            name=study_code(step)
            if name in STUDY_CODES:result[name]+=1
    return dict(sorted(result.items()))


def paused_snapshot(z, paused, detail=None):
    """Physical coverage only. Never treat a retained row as current recall authority."""
    name='life-memory/episodic-v1.sqlite3'
    pointers=[r['key'] for r in paused if r.get('visibility')=='public-event'
              and isinstance(r.get('key'),str) and r['key']]
    out={'publicPointers':len(pointers),'readable':False}
    if not pointers or not hasattr(sqlite3.Connection,'deserialize'):return out
    db=sqlite3.connect(':memory:')
    try:
        if z.getinfo(name).file_size>32*1024*1024:return out
        manifest=json.loads(z.read('life-memory/episodic.json'))
        if manifest!={'format':'dafeiyu-episodic-sqlite','version':1,'database':'episodic-v1.sqlite3'}:return out
        if any(name+suffix in z.namelist() for suffix in ('-wal','-journal')):return out
        db.deserialize(z.read(name))
        db.execute('PRAGMA trusted_schema=OFF')
        db.execute('PRAGMA query_only=ON')
        budget=iter(range(2000))
        db.set_progress_handler(lambda:next(budget,None) is None,1000)
        # Match the gateway's first-row precedence for direct and derived ids.
        aliases=defaultdict(set)
        for key in pointers:
            aliases[key].add(key)
            aliases['e-'+hashlib.sha256(key.encode()).hexdigest()[:18]].add(key)
        hits={}
        eligibility={}
        for (body,) in db.execute('SELECT body FROM episodic_rows ORDER BY position'):
            row=json.loads(body)
            for alias in (row.get('id'),row.get('key')):
                for key in aliases.get(alias,()):
                    clear=(row.get('visibility')=='public-event' and row.get('stage')=='clear'
                           and row.get('kind')!='experience' and bool(row.get('text')))
                    hits.setdefault(key,'clearPublic' if clear else 'otherMatch')
                    tagged=bool(re.fullmatch('[a-f0-9]{16}',str(row.get('accountTag',''))))
                    eligible=('clearTagged' if tagged else 'clearUntagged') if clear else (
                        'explicitlyForgotten' if row.get('stage')=='forgotten' and row.get('visibility')=='public-event' else 'other')
                    eligibility.setdefault(key,eligible)
        if detail is not None:
            detail['physicalState']=dict(Counter(eligibility.get(k,'unmatched') for k in pointers))
            detail['legacyPauseState']=dict(Counter(eligibility.get(r.get('key'),'unmatched') for r in paused
                if r.get('visibility')=='public-event' and r.get('lastError')=='大肥鱼已暂停，不生成互动回复'))
        return {**out,'readable':True,**Counter(hits.get(k,'unmatched') for k in pointers)}
    except (KeyError,ValueError,TypeError,AttributeError,sqlite3.Error,RecursionError):
        return out
    finally:db.close()


def prompt_usage(traces):
    """Only delivered model inputs, not estimates from component capacities."""
    parts=('voice','material','study','skills','menu','selection','other')
    groups=defaultdict(list)
    for trace in traces:
        version=trace_version(trace)
        for step in trace_steps(trace):
            size=step.get('inputChars')
            if step.get('type')!='model-input' or type(size)!=int or not 0<size<2**53:
                continue
            scene=step.get('modelScene')
            if not scene and step.get('action')=='consider_inner_life':
                scene='inner-life'
            if scene not in ('life-motivation','inner-life','autonomous-life','life-continuation','local-owner-only','social-fast'):
                continue
            b=step.get('budget')
            valid=isinstance(b,dict) and all(type(b.get(k))==int and b[k]>=0 for k in parts) and sum(b[k] for k in parts)==size
            groups[version,scene].append((size,b if valid else None))
    def stats(values):
        ordered=sorted(values)
        return {'n':len(values),'median':ordered[(len(values)-1)//2],
                'p95':ordered[(95*len(values)-1)//100],'max':ordered[-1]}
    result={}
    for (version,scene),rows in sorted(groups.items()):
        measured=[b for size,b in rows if b is not None]
        targets=[size>b['target'] for size,b in rows if b and type(b.get('target'))==int and 0<b['target']<2**53]
        result.setdefault(version,{})[scene]={**stats([size for size,b in rows]),'measured':len(measured),
            'withTarget':len(targets),'overTarget':sum(targets),
            'parts':{k:stats([b[k] for b in measured]) for k in parts} if measured else {}}
    return result


def audit(paths):
    events, timeline, runs, traces, sessions, calls, transactions = ({} for _ in range(7))
    episodes, intentions = {}, {}
    writes, reads = defaultdict(set), {}
    integrity, coverage = set(), []
    for path in sorted(paths, key=lambda p: p.name):
        sample = {'skillLearningHeads': 0, 'skillLearningIndexes': 0}
        starts, snapshot_runs, snapshot_traces, receipts = [], [], [], []
        scoped_traces,scoped_calls,captured=[],defaultdict(list),None
        # Rotation moves the current journal to .old. Keep multiplicity across
        # both files in one export, then take the maximum across overlapping ZIPs.
        seen = Counter()
        completed = None
        with ZipFile(path) as z:
            members=Counter(z.namelist())
            for name in z.namelist():
                category = name.partition('/')[0]
                if name.startswith('life-memory/archive/') and name.endswith('.jsonl'):
                    with z.open(name) as stream:
                        for line in stream:
                            row = json.loads(line)
                            events[row['id']] = (row['recordedAt'], row['event']['kind'])
                elif category == 'model-invocations' and name.endswith(('.jsonl', '.jsonl.old')):
                    with z.open(name) as stream:
                        for line in stream:
                            try:
                                obj = json.loads(line)
                                if not isinstance(obj,dict):
                                    raise ValueError
                            except (ValueError,RecursionError):
                                sample['invalidModelRows']=sample.get('invalidModelRows',0)+1
                                continue
                            key = (name.split('/')[-1].split('.')[0], line.strip())
                            seen[key] += 1
                            calls[key, seen[key]] = obj
                            account=key[0]
                            if re.fullmatch(r'model-invocations/[a-f0-9]{16}\.jsonl(?:\.old)?',name):
                                scoped_calls[hashlib.sha256(account.encode()).hexdigest()[:24]].append(obj)
                elif name in ('duty.log', 'duty.log.1'):
                    with z.open(name) as stream:
                        for line in stream:
                            receipt=culture_receipt(line)
                            if receipt:receipts.append(receipt)
                            hit = re.search(rb'(session|life) (linked|unverified|no-replay|duplicate|full|ambiguous|unrelated|revoked|conflict|invalid|damaged|storage|replay-expired)\s*$',line) if '视频课题关联 '.encode() in line else None
                            if '统一互动后台已启动'.encode() in line:
                                match = re.match(r'^(\S+)\s+大肥鱼 (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?) 统一互动后台已启动',
                                                 line[:200].decode('utf-8','ignore'))
                                if match:
                                    try:
                                        stamp = datetime.fromisoformat(match[1])
                                        if stamp.tzinfo:
                                            starts.append((stamp, match[2]))
                                    except ValueError:
                                        pass
                            if hit:
                                key = '/'.join(v.decode() for v in hit.groups())
                                totals = sample.setdefault('videoStudyOutcomes', {})
                                totals[key] = totals.get(key, 0) + 1
                            if b':matches-recorded-shipped' in line:
                                integrity.add(line.strip())
                elif name.endswith('.json'):
                    if category == 'life-agent-events':
                        for r in json.loads(z.read(name))['timeline']:
                            timeline[name, r['at']] = r
                    elif category == 'life-shared-bili-links':
                        # Raw per-export counts, never presented as the current
                        # account's eligible or recently displayed records.
                        rows=json.loads(z.read(name)).get('items',[])
                        if isinstance(rows,list):
                            totals=sample.setdefault('storedVideoMaterials',{'public':0,'ownerOrFriend':0})
                            for row in rows:
                                if not isinstance(row,dict) or row.get('parentId'):continue
                                ref=row.get('ref')
                                if (row.get('resolvedKind') or (ref.get('kind') if isinstance(ref,dict) else None))!='video':continue
                                if row.get('senderRole')=='public':totals['public']+=1
                                elif row.get('senderRole') in ('owner','friend'):totals['ownerOrFriend']+=1
                    elif category == 'life-decision-traces':
                        r = json.loads(z.read(name))
                        traces[name, r['id']] = r
                        snapshot_traces.append(r)
                        scoped_traces.append((name,r))
                    elif category == 'life-episode-sessions':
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
                        snapshot_runs = d['runs']
                        for r in snapshot_runs:
                            runs[r['at'], r.get('domain')] = r
                        sample['reflectionRetryPaused'] = sum(
                            r.get('status') == 'pending' and r.get('retryPaused') is True for r in d['candidates'])
                        paused=[r for r in d['candidates'] if r.get('status')=='pending' and r.get('retryPaused') is True]
                        sample['reflectionPausedByDispatch']=sum(r.get('lastError')=='大肥鱼已暂停，不生成互动回复' for r in paused)
                        sample['reflectionPausedOther']=len(paused)-sample['reflectionPausedByDispatch']
                        sample['pausedAlreadyRearmed']=sum(r.get('recoveryRearmed') is True for r in paused)
                        sample['pausedPreflight']=paused_preflight(paused)
                        if paused:sample['pausedSnapshot']=paused_snapshot(z,paused,sample['pausedPreflight'])
                        sample['candidates'] = counts(d['candidates'], 'status', ['reviewed','reflected','pending'])
                    elif category == 'local-workbench' and name.endswith('/index.json'):
                        check=sample.setdefault('archiveHeadIntegrity',dict(verified=0,missing=0,invalid=0,invalidIndexes=0))
                        evidence=sample.setdefault('verifiedArchiveProjectCoverage',dict.fromkeys(('readable','selfProjects','practiced','attempts','missingProgress','revisions','withWork','withMethod','withReview','transferred','withRecognition'),0))
                        sample['skillLearningHeads'] += verify_exported_heads(z,name,members,check,evidence)
                        sample['skillLearningIndexes'] += 1
                    elif name == '_diagnostics/instant-thought-text-evidence.json':
                        d = json.loads(z.read(name))
                        # Aggregate only. This CLI never prints original private text or reference IDs.
                        if isinstance(d, dict):
                            sample['instantThoughtTextStats'] = thought_text_stats(d.get('rows'))
                            sample['instantThoughtTextCoverage'] = {k:d[k] for k in
                                ('availableRows','observedTraceRefs','matchedTraceRefs') if type(d.get(k)) is int}
                            if d.get('sourceState') in ('present','missing','unsafe-or-unreadable','python-helper-unavailable'):
                                sample['instantThoughtTextCoverage']['sourceState'] = d['sourceState']
                    elif name == '_diagnostics/export-health.json':
                        try:
                            health=json.loads(z.read(name))
                            if isinstance(health,dict):
                                completed=model_time({'at':health.get('completedAt')})
                        except (ValueError,RecursionError):
                            pass
                    elif name == '_diagnostics/live-status-snapshot.json':
                        d=json.loads(z.read(name))
                        if isinstance(d,dict):
                            captured=model_time({'at':d.get('capturedAt')})
                            v=d.get('pluginVersion')
                            if isinstance(v,str) and len(v)<=76 and re.fullmatch(r'\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?',v):sample['runtimeVersion']=v
                            if isinstance(d.get('isLive'),bool):sample['runtimeIsLive']=d['isLive']
                            scheduler=d.get('scheduler')
                            if isinstance(scheduler,dict):
                                sample['scheduler']={k:scheduler[k] for k in ('running','executing','busy','expected')
                                                     if type(scheduler.get(k)) is bool}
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
                                ('listed','readable','unreadable','unreadableScopes','sessionSuggestions','nestedHeads','verifiedCopies','summaryOnly','noteChecks','matchingWorkChecks','historicalWorkChecks','autonomousTracks','plannedSkills','selectedPortraits','withdrawnPortraits','researchHeads','skillHeads','legacyHeads','mergedHeads','ideaLinkedHeads','instantHeads','candidateFrames','sourceLinks','subjectLinks','observationLinks','legacyLinks',
                                 'pendingReview','textReferences','storedOwnerImages',
                                 'missingOwnerImages','accepted','deferred','declined','awaitingDecision','adjusted',
                                 'practiced','selfProjects','attempts','revisions','missingProgress','checkedText','failedTextCheck','withWork','withDrawing','withPictureObservation','withFrames','withRecognition','withSightings','linkedSessionFrames','linkedLifeFrames','pendingImageRequests','transferred','withMethod','withReview') if type(work.get(k)) is int}
                        recorded={'studyEvidence':('privateEvidenceOccurrences',STUDY_CODES),
                                  'drawingClaimCoverage':('drawingClaimCoverage',('prepared/reserved','prepared/queued','prepared/confirmed','prepared/unknown','prepared/blocked','prepared/partial','prepared/skipped','prepared/unknown-status','no-drawing','unclassified'))}
                        for key,(field,allowed) in recorded.items():
                            source=d.get(field)
                            if isinstance(source,dict):sample[key]={k:source[k] for k in allowed if type(source.get(k)) is int}
                    elif name == 'main-session-memory.json':
                        d = json.loads(z.read(name))
                        sample['history'] = len(d['history'])
                        sample['queue'] = len(d['queue'])
                        sample['stickerAttempts'] = counts([r for r in d.get('ownerChatAttempts', []) if r.get('stickerPrepared') is True], 'status', ['queued','confirmed','unknown'])
                        sample['ownerAttempts'] = counts(d.get('ownerChatAttempts', []), 'status', ['queued','confirmed','unknown'])
            # Active files supersede archived copies of the same scoped run.
            # Do not borrow a version from the current boot for an old trace.
            known={(name.rsplit('/',1)[0],r['id']) for name,r in scoped_traces}
            for name,r in archived_traces(z,sample):
                key=(name.rsplit('/',1)[0],r['id'])
                if key in known:
                    sample['duplicateArchivedTraces']=sample.get('duplicateArchivedTraces',0)+1
                    continue
                known.add(key)
                sample['additionalArchivedTraces']=sample.get('additionalArchivedTraces',0)+1
                traces.setdefault((name,r['id']),r)
                scoped_traces.append((name,r))
                snapshot_traces.append(r)
            if scoped_traces:
                sample['continuityByDay']=daily_continuity(scoped_traces)
                sample['traceCoverageByVersion']=trace_version_coverage(r for _,r in scoped_traces)
            # A journal timestamp alone never establishes a running version.
            # In offline exports, the export end is merely an upper bound.
            bound=captured if captured is not None else completed
            if bound is not None:
                starts=[pair for pair in starts if pair[0].timestamp()*1000<=bound]
            since, version = max(starts, default=(None,None))
            ambiguous=any(at==since and v!=version for at,v in starts)
            if ambiguous:
                sample['startConflict']=True
                since=None
            version_since=None
            if since and sample.get('runtimeVersion') == version:
                sample['lastObservedStart'] = since.isoformat()
                sample['reflectionSinceStart'] = reflection_since(snapshot_runs,since,captured)
                # Across observed restarts of the same version, but never
                # bridge a recorded intervening different version.
                version_since=since
                for stamp, candidate in reversed(sorted(set(starts))):
                    if candidate!=version:break
                    version_since=stamp
                sample['firstObservedStartOfCurrentVersionSequence']=version_since.isoformat()
                sample['reflectionSinceVersionStart']=reflection_since(snapshot_runs,version_since,captured)
                sample['versionWindows']=scoped_windows(starts,version_since,scoped_traces,scoped_calls,snapshot_runs,bound,receipts)
                sample['unscopedTraceFiles']=sum(not re.fullmatch(r'life-decision-traces/[a-f0-9]{24}/[^/]+',name) for name,_ in scoped_traces)
                sample['captureTimeKnown']=captured is not None
                if snapshot_traces:
                    sample['retainedStudyEvidenceSinceVersionStart']=retained_study_since(snapshot_traces,version_since,captured)
            else:
                if since and 'runtimeVersion' not in sample and bound is not None and len(version)<=76:
                    observed=scoped_windows(starts,since,scoped_traces,scoped_calls,snapshot_runs,bound,receipts)[0]
                    sample['observedLogWindow']={
                        'logVersion':version,'runtimeVerified':False,
                        'endSource':'capturedAt' if captured is not None else 'completedAt',
                        'endMs':int(bound),**observed}
                since = None
            culture = culture_counts(z, since, version_since,captured)
            if culture is not None:
                sample['culture'] = culture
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
    scene_rows=defaultdict(list)
    for row in calls.values():
        scene=row.get('scene')
        scene_rows[scene if scene in ('behaviorDecision','reflection','interaction','video-summary','vision','memory','socialDecision','expression') else 'other'].append(row)
    failed = [x for x in calls.values() if x.get('result') == 'failed']
    totals=usage_coverage(list(calls.values()))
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
        'promptCharsByVersion': prompt_usage(traces.values()),
        'traceCoverageByVersion': trace_version_coverage(traces.values()),
        'visibleFocusSteps': focus_steps(traces.values()),
        'traceWindow': window(r['at'] for r in traces.values()),
        'traces': counts(traces.values(), 'state', ['finished','running']),
        'truncatedTraces': sum(r.get('detailTruncated') is True for r in traces.values()),
        'usageCoverage':totals,
        'usageReconciliation':usage_reconciliation(scene_rows),
        'usageByScene':{key:usage_coverage(group) for key,group in scene_rows.items()},
        'modelInvocations': len(calls), 'modelFailures': len(failed),
        'retainedHostUsage': {'reported':totals['reports'],'unreported':len(calls)-totals['reports'],
                              'reportedTokens':totals['tokens']},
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
