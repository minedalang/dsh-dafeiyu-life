#!/usr/bin/env python3
"""Fixed-path cross-video meme evidence review. No network or AI access."""
import time,hashlib,json,sqlite3,sys,re,datetime,os,unicodedata
from pathlib import Path

def term_key(value):
    return unicodedata.normalize('NFKC',str(value or '')).strip().casefold()


def names_of(row):
    return {term_key(v) for v in [row['key'],row['name'],*re.split(r'[,，、;；|/\n]',row['aliases'] or '')] if term_key(v)}


# Literal titles or a single vetted term. Discussion excerpts are never stored.
# These are tentative names, NOT explanations, characters, mood or visual identifications.
STOP={'最新','完整版','合集','原创','搞笑','视频','推荐','剪辑','高能','必看','日常','体验','官方','直播','测试','介绍','挑战','投稿','翻唱','音乐','游戏','更新','教程','番剧'}
BV=re.compile(r'^BV[0-9A-Za-z]{10}$')
GENERIC_MARKER=re.compile(r'^(?:day\s*\d{1,4}(?:[.\-]\d{1,4})?|第[0-9零〇一二三四五六七八九十百]+天|第[0-9零〇一二三四五六七八九十百]+期|经验开源|经验分享|教程合集|资源分享|作品展示)$',re.I)
STRONG_BODY_EVIDENCE={'字幕','评论','弹幕','简介','其他文字','核验简介'}
def generic_marker(name):return bool(GENERIC_MARKER.fullmatch(str(name or '').strip()))


def title_candidates(title):
    if not isinstance(title,str): return []
    if re.search(r'https?://|(?:cookie|token|password|sessdata|secret)',title,re.I):return []
    title=re.sub(r'[\x00-\x1f\x7f-\x9f]',' ',title)[:160]
    parts=re.findall(r'#([^#\n]{2,24})#|[《「“]([^》」”]{2,24})[》」”]|【([^】]{2,24})】|"([^"\n]{2,24})"',title)
    names=[]
    for choices in parts:
        name=next((x for x in choices if x),'').strip(' #~!！,，.。 ')
        if len(name)<2 or name in STOP or generic_marker(name) or len(name)>24:continue
        if not re.search(r'[\u4e00-\u9fffA-Za-z]',name):continue
        if re.search(r'https?://|(?:cookie|token|password|sessdata|secret)',name,re.I):continue
        if name not in names:names.append(name)
    return names[:3]

def init_db(con):
    with con:
        con.execute('''CREATE TABLE IF NOT EXISTS memes (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL, aliases TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT '梗',
            meaning TEXT NOT NULL, confidence TEXT NOT NULL DEFAULT '待核实',
            created_at TEXT NOT NULL, updated_at TEXT NOT NULL, review_status TEXT NOT NULL DEFAULT 'approved')''')
        con.execute('''CREATE TABLE IF NOT EXISTS meme_sources (meme_id INTEGER NOT NULL,bvid TEXT NOT NULL,
            evidence_type TEXT NOT NULL,evidence TEXT NOT NULL,noted_at TEXT NOT NULL, PRIMARY KEY(meme_id,bvid))''')
        con.execute('''CREATE TABLE IF NOT EXISTS meme_observations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,bvid TEXT NOT NULL,
            evidence TEXT NOT NULL,evidence_type TEXT NOT NULL,created_at TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',UNIQUE(name,bvid))''')

def known_names(con):
    index={}
    for row in con.execute('SELECT * FROM memes'):
        for k in names_of(row):index.setdefault(k,[]).append(row)
    return index

# Legacy working-set size and IPC page, never a storage cap. Existing
# singleton shelving is reversible. Even parked titles participate in review.
PENDING_CAPACITY=300


def pending_capacity(used):
    return {'used':used,'limit':PENDING_CAPACITY,'remaining':max(0,PENDING_CAPACITY-used)}


def usable(name,bv):
    return bool(isinstance(name,str) and name.strip() and isinstance(bv,str) and BV.fullmatch(bv) and not generic_marker(name))


def review_window(con,progress):
    # Walk group anchors, not individual videos. Freeze the high-water mark
    # for this pass so continual intake cannot prevent a return to older rows.
    con.create_function('term_key',1,term_key)
    cursor=progress.get('cursor',{})
    after,end,turn=(cursor.get(k,0) for k in ('after','end','turn'))
    where="status IN ('pending','parked-title') AND usable(name,bvid)"
    def anchors():
        return con.execute(f"""SELECT term_key(name) k, MIN(id) anchor FROM meme_observations
            WHERE {where} GROUP BY term_key(name) HAVING MIN(id)>? AND MIN(id)<=?
            ORDER BY anchor LIMIT ?""",(after,end,PENDING_CAPACITY)).fetchall()
    page=anchors() if end else []
    if not page:
        after=0
        turn+=int(bool(end))
        end=con.execute('SELECT COALESCE(MAX(id),0) FROM meme_observations').fetchone()[0]
        page=anchors()
    rows=[]
    if page:
        # One scan, independent of pool size in the response. Keep a
        # corroboration set together and rotate examples within a large group.
        groups={r['k']:[] for r in page}
        for row in con.execute(f"""SELECT id,name,evidence_type FROM meme_observations WHERE {where} ORDER BY id"""):
            group=groups.get(term_key(row['name']))
            if group is not None:group.append((row['id'],row['evidence_type']))
        ids=[]
        for item in page:
            group=groups[item['k']]
            if ids and len(ids)+len(group)>PENDING_CAPACITY:break
            offset=turn%len(group)
            ordered=group[offset:]+group[:offset]
            if len(ordered)>PENDING_CAPACITY:
                # Reserve just the corroborating core. A long run of stronger
                # observations must not permanently hide the rest of the group.
                core=sorted(ordered,key=lambda r:0 if r[1]=='核验简介' else 1 if r[1] in STRONG_BODY_EVIDENCE else 2)[:3]
                ordered=core+[row for row in ordered if row not in core]
            ids.extend(i for i,_ in ordered[:PENDING_CAPACITY])
        lookup={r['id']:dict(r) for r in con.execute("SELECT * FROM meme_observations WHERE id IN ("+
                ','.join('?' for _ in ids)+')',ids)}
        rows=[lookup[i] for i in ids]
        # The group anchor may lie outside a rotated sample.
        anchors_by_name={r['k']:r['anchor'] for r in page}
        for r in rows:r['anchor']=anchors_by_name[term_key(r['name'])]
    return rows,dict(after=after,end=end,turn=turn)


def status_page(con,status,after):
    result=[]
    for r in con.execute("SELECT * FROM meme_observations WHERE status=? AND id>? ORDER BY id",(status,after)):
        if r['evidence_type']=='标题' and generic_marker(r['name']):continue
        if len(result)==PENDING_CAPACITY:return result,True
        result.append(dict(r))
    return result,False


def archive_markers(con):
    # Only run inside an authorized observation transaction. Preserve source,
    # id and observation time. Reuse literal quotations, never infer meanings.
    old=con.execute("SELECT * FROM meme_observations WHERE status='pending' AND evidence_type='标题' ORDER BY id").fetchall()
    markers=[r for r in old if generic_marker(r['name'])]
    con.executemany("UPDATE meme_observations SET status='ignored-title' WHERE id=?",[(r['id'],) for r in markers])
    return markers

def history_available(con):
    return con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meme_learning_history'").fetchone() is not None


def record_change(con,row,action,now,*,target=None,meaning=None,ids=()):
    # In the existing SQLite transaction. Never read history as live knowledge.
    con.execute("""CREATE TABLE IF NOT EXISTS meme_learning_history(
        seq INTEGER PRIMARY KEY, meme_id INTEGER NOT NULL, action TEXT NOT NULL,
        previous TEXT, current TEXT, changed_at TEXT, target INTEGER, evidence_ids TEXT)""")
    con.execute("""INSERT INTO meme_learning_history(meme_id,action,previous,current,changed_at,target,evidence_ids)
        VALUES(?,?,?,?,?,?,?)""",(row['id'],action,row['meaning'],meaning,now,target,json.dumps(ids)))


def maintenance_state(con):
    if not history_available(con):return {}
    return {r['meme_id']:r for r in con.execute("""SELECT h.* FROM meme_learning_history h JOIN
        (SELECT meme_id,MAX(seq) seq FROM meme_learning_history GROUP BY meme_id) latest ON h.seq=latest.seq""")}


def autonomous_version(con,row,state):
    # Legacy rows require a complete trail back to reflected observations.
    # No bare name match, alias, manual approval, or unsourced text qualifies.
    if (row['review_status']!='approved' or row['confidence']!='待核实' or row['aliases'] or
            term_key(row['name'])!=term_key(row['key']) or not 10<=len(row['meaning'])<=220):return None
    last=state.get(row['id'])
    if last:
        if last['action']!='revise' or last['current']!=row['meaning'] or last['changed_at']!=row['updated_at']:return None
    elif row['created_at']!=row['updated_at']:return None
    sources=list(con.execute('SELECT * FROM meme_sources WHERE meme_id=? ORDER BY bvid',(row['id'],)))
    if len(sources)<2:return None
    for src in sources:
        evidence=con.execute("""SELECT name FROM meme_observations WHERE bvid=? AND evidence_type=? AND evidence=?
            AND created_at=? AND status='reflected'""",(src['bvid'],src['evidence_type'],src['evidence'],src['noted_at']))
        if not any(term_key(o['name'])==term_key(row['name']) for o in evidence):return None
    snapshot=[dict(row),[dict(s) for s in sources],last['seq'] if last else None]
    return hashlib.sha256(json.dumps(snapshot,sort_keys=True).encode()).hexdigest()


def active_matches(index,key,state):
    return [r for r in index.get(key,[]) if not (r['review_status']=='rejected' and
            r['id'] in state and state[r['id']]['action']=='merge')]


def merge_duplicates(con):
    if 'review_status' not in {r[1] for r in con.execute('PRAGMA table_info(memes)')}:return 0
    state=maintenance_state(con)
    index=known_names(con)
    merged=0
    for key,group in index.items():
        if len(group)<2:continue
        matches=active_matches(index,key,state)
        if len(matches)<2 or len({(r['kind'],r['meaning']) for r in matches})!=1:continue
        if not all(autonomous_version(con,r,state) for r in matches):continue
        keep,*others=sorted(matches,key=lambda r:r['id'])
        for row in others:
            if con.execute("""SELECT 1 FROM meme_sources a JOIN meme_sources b USING(bvid)
                    WHERE a.meme_id=? AND b.meme_id=? AND (a.evidence!=b.evidence OR a.evidence_type!=b.evidence_type)""",
                    (keep['id'],row['id'])).fetchone():continue
            now=datetime.datetime.now().astimezone().isoformat()
            con.execute("""INSERT OR IGNORE INTO meme_sources SELECT ?,bvid,evidence_type,evidence,noted_at
                FROM meme_sources WHERE meme_id=?""",(keep['id'],row['id']))
            record_change(con,row,'merge',now,target=keep['id'])
            con.execute("UPDATE memes SET review_status='rejected',updated_at=? WHERE id=?",(now,row['id']))
            merged+=1
    return merged


def corroborated(con,mid,name,src):
    # Only independent new body excerpts mentioning the term itself.
    known={r[0] for r in con.execute('SELECT bvid FROM meme_sources WHERE meme_id=?',(mid,))}
    bodies={r['bvid']:term_key(r['evidence']) for r in src if r['evidence_type']=='核验简介' and BV.fullmatch(r['bvid'])
            and r['bvid'] not in known and name in term_key(r['evidence']) and term_key(r['evidence'])!=name}
    return len(set(bodies.values()))>=2


def parked_count(con):
    return con.execute("SELECT count(*) FROM meme_observations WHERE status='parked-title'").fetchone()[0]


def admit_support(con,key,bv,used):
    # Called under BEGIN IMMEDIATE. Only move tentative one-video title
    # hints. Never evict a concept, protected name, body or multi-source set.
    if used<PENDING_CAPACITY and not parked_count(con):return (0,0)
    rows=con.execute("""SELECT id,name,bvid,evidence_type,status FROM meme_observations
                        WHERE status IN ('pending','parked-title') ORDER BY id""").fetchall()
    groups={}
    for row in rows:groups.setdefault(term_key(row['name']),[]).append(row)
    group=groups.get(key,[])
    sleeping=[r for r in group if r['status']=='parked-title']
    needed=min(len(sleeping)+1,max(0,used+len(sleeping)+1-PENDING_CAPACITY))
    if needed:
        if not any(BV.fullmatch(r['bvid']) and r['bvid']!=bv for r in group):return None
        protected=known_names(con)
        candidates=[g[0] for k,g in groups.items() if k!=key and k not in protected and len(g)==1
                    and g[0]['status']=='pending' and g[0]['evidence_type']=='标题' and BV.fullmatch(g[0]['bvid'])]
        # When every active row is protected, expand the working set.
        # No replacement and no lost corroboration for the incoming group.
        needed=min(needed,len(candidates))
        con.executemany("UPDATE meme_observations SET status='parked-title' WHERE id=?",
                        [(r['id'],) for r in candidates[:needed]])
    con.executemany("UPDATE meme_observations SET status='pending' WHERE id=?",[(r['id'],) for r in sleeping])
    return needed,len(sleeping)


def restore_titles(con):
    used=con.execute("SELECT COUNT(*) FROM meme_observations WHERE status='pending'").fetchone()[0]
    return con.execute("""UPDATE meme_observations SET status='pending' WHERE id IN
                        (SELECT id FROM meme_observations WHERE status='parked-title' ORDER BY id LIMIT ?)""",
                       (max(0,PENDING_CAPACITY-used),)).rowcount


def remember_pool(con,phase,values):
    # Two snapshots in the same transaction as the observations. Only
    # aggregate counters and the rotation of internal observation ids.
    con.execute("CREATE TABLE IF NOT EXISTS meme_pool_progress(phase TEXT PRIMARY KEY,payload TEXT NOT NULL)")
    con.execute("INSERT OR REPLACE INTO meme_pool_progress VALUES(?,?)",
                (phase,json.dumps(dict(values,at=int(time.time()*1000)))))


def pool_progress(con):
    if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='meme_pool_progress'").fetchone():return {}
    result={}
    for phase,raw in con.execute("SELECT phase,payload FROM meme_pool_progress WHERE length(payload)<=8192"):
        if phase not in ('intake','review'):continue
        try:
            data=json.loads(raw)
            if not isinstance(data,dict):continue
            result[phase]={k:v for k,v in data.items() if k in ('at','added','duplicates','upgraded','capacityBlocked',
                'parkedNow','restored','created','reviewed','revised','supplemented','offered','considered','proposed','validated')
                and type(v) is int and 0<=v<2**53}
            cursor=data.get('cursor')
            if phase=='review' and isinstance(cursor,dict) and all(type(cursor.get(k)) is int and
                    0<=cursor[k]<2**53 for k in ('after','end','turn')) and cursor['after']<=cursor['end']:
                result['cursor']={k:cursor[k] for k in ('after','end','turn')}
            order=data.get('order')
            if phase=='review' and isinstance(order,list) and len(order)<=PENDING_CAPACITY and all(type(i) is int and 0<i<2**53 for i in order):
                result['order']=order
        except (ValueError,TypeError):pass
    return result


def observe(con,payload):
    videos=payload.get('videos') if isinstance(payload,dict) else None
    if not isinstance(videos,list):return {'ok':False,'error':'invalid videos'}
    added=0;duplicates=0;capacity_blocked=0;parked=0;restored=0
    with con:
        con.execute('BEGIN IMMEDIATE')
        merged=merge_duplicates(con)
        markers=archive_markers(con)
        count=con.execute("SELECT COUNT(*) FROM meme_observations WHERE status='pending'").fetchone()[0]
        # Only the submitted BVs are relevant, including already reflected terms.
        seen={}
        upgraded=0
        index=None
        for item in videos[:15]:
            bv=str(item.get('bvid') or '') if isinstance(item,dict) else ''
            title=item.get('title') if isinstance(item,dict) else None
            if not BV.fullmatch(bv) or not isinstance(title,str) or len(title)>250:continue
            evidence=re.sub(r'[\x00-\x1f\x7f-\x9f]',' ',title)[:160]
            kind='标题'
            if 'verifiedDescription' in item:
                desc=item['verifiedDescription']
                if ('hint' in item or not isinstance(desc,str) or not 1<=len(desc)<=160 or
                        re.search(r'[@＠]|https?://|(?:cookie|token|password|sessdata|secret)',desc,re.I)):continue
                if 'review_status' not in {r[1] for r in con.execute('PRAGMA table_info(memes)')}:continue
                if index is None:
                    state=maintenance_state(con)
                    index=known_names(con)
                names=[]
                for key in index:
                    if not key or key not in term_key(title) or key not in term_key(desc):continue
                    current=active_matches(index,key,state)
                    if len(current)!=1:continue
                    prior=current[0]
                    if (prior['name'] in title and prior['name'] in desc and autonomous_version(con,prior,state)
                        and not con.execute('SELECT 1 FROM meme_sources WHERE meme_id=? AND bvid=?',(prior['id'],bv)).fetchone()):
                        names.append(prior['name'])
                # For unconfirmed terms accept only an existing, unambiguous
                # literal title from another BV. Never mine free description
                # text, revive a moderated alias or infer a meaning here.
                pending={}
                for r in con.execute('''SELECT name,bvid FROM meme_observations
                        WHERE status IN ('pending','parked-title') AND evidence_type='标题' '''):
                    if BV.fullmatch(r['bvid']) and r['bvid']!=bv:
                        pending.setdefault(term_key(r['name']),set()).add(r['name'])
                for name in title_candidates(title):
                    key=term_key(name)
                    if key not in index and pending.get(key)=={name} and name in desc and name not in names:
                        names.append(name)
                kind='核验简介'
                evidence=desc
            elif 'hint' in item:
                hint=item['hint']
                if not isinstance(hint,str) or hint not in evidence or not re.fullmatch(r'[\w ]{2,24}',hint) or title_candidates('【'+hint+'】')!=[hint]:continue
                if item.get('discussionTerm') is True:
                    if hint!=title:continue
                    kind='讨论词'
                names=[hint]
            else:
                names=title_candidates(title)
            for name in names:
                if bv not in seen:
                    seen[bv]={term_key(r['name']) for r in con.execute('SELECT name FROM meme_observations WHERE bvid=?',(bv,))}
                key=term_key(name)
                if key in seen[bv]:
                    if kind=='核验简介':
                        updated=con.execute('''UPDATE meme_observations SET evidence=?,evidence_type=?
                            WHERE bvid=? AND name=? AND status='pending' AND evidence_type IN ('标题','讨论词')''',
                            (evidence,kind,bv,name)).rowcount
                        if updated:
                            upgraded+=updated
                            continue
                    duplicates+=1
                    continue
                seen[bv].add(key)
                shift=admit_support(con,key,bv,count+added)
                if shift is None:
                    # Reserve the spare title shelf for a genuinely new
                    # singleton. A second BV can wake it via admit_support.
                    if (kind=='标题' and count+added>=PENDING_CAPACITY
                            and key not in known_names(con) and not any(term_key(r[0])==key for r in
                            con.execute("SELECT name FROM meme_observations WHERE status IN ('pending','parked-title')"))):
                        now=datetime.datetime.now().astimezone().isoformat(timespec='seconds')
                        con.execute("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at,status) VALUES(?,?,?,?,?,'parked-title')",
                                    (name,bv,evidence,kind,now))
                        parked+=1
                        continue
                    # Bodies, discussion terms and protected names remain
                    # active even when there is no movable singleton.
                    shift=(0,0)
                moved,woke=shift
                parked+=moved
                restored+=woke
                count+=woke-moved
                now=datetime.datetime.now().astimezone().isoformat(timespec='seconds')
                before=con.total_changes
                con.execute('INSERT OR IGNORE INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,?,?)',
                    (name,bv,evidence,kind,now))
                if con.total_changes==before:raise ValueError('observation not inserted')
                added+=1
        recovered=0
        for r in markers:
            if not BV.fullmatch(r['bvid']):continue
            for name in title_candidates(r['evidence']):
                recovered+=con.execute("INSERT OR IGNORE INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题',?)",
                    (name,r['bvid'],r['evidence'],r['created_at'])).rowcount
        if added or duplicates or upgraded or capacity_blocked or parked or restored:
            remember_pool(con,'intake',dict(added=added,duplicates=duplicates,upgraded=upgraded,
                capacityBlocked=capacity_blocked,parkedNow=parked,restored=restored))
    return {'ok':True,'added':added,'recovered':recovered,'pending':count+added+recovered,
            'parkedNow':parked,'restored':restored,'duplicates':duplicates,'merged':merged,'upgraded':upgraded,'capacityBlocked':capacity_blocked,
            'capacity':pending_capacity(count+added+recovered)}

def operate(home,mode,payload=None):
    home=Path(home).resolve();file=home/'meme-memory.sqlite3'
    if file.is_symlink():return {'ok':False,'error':'unsafe database path'}
    if not file.exists() and mode!='observe':return {'ok':True,'rows':[],'pending':0,**({'capacity':pending_capacity(0)} if mode=='list' else {})}
    if mode=='observe' and not file.exists():home.mkdir(parents=True,exist_ok=True)
    con=sqlite3.connect(file,timeout=8);con.row_factory=sqlite3.Row
    try:
        # Match the portable SQLite snapshot ceiling in data-backup-sqlite.py.
        # Connection-local only. Refuse growth atomically, never shrink old DBs.
        if mode in ('observe','commit'):
            page_size=con.execute('PRAGMA page_size').fetchone()[0]
            con.execute('PRAGMA max_page_count='+str((24*1024*1024)//page_size))
        init_db(con)
        if mode=='observe':return observe(con,payload)
        if mode=='list':
            # Count actual occupied slots and project candidates in one read
            # snapshot. Old markers can occupy capacity without being usable.
            con.execute('BEGIN')
            used=con.execute("SELECT COUNT(*) FROM meme_observations WHERE status='pending'").fetchone()[0]
            con.create_function('usable',2,usable)
            available=con.execute("SELECT COUNT(*) FROM meme_observations WHERE status IN ('pending','parked-title') AND usable(name,bvid)").fetchone()[0]
            progress=pool_progress(con)
            options=payload if isinstance(payload,dict) else {}
            timing={}
            if options.get('review') is True:
                rows,cursor=review_window(con,progress)
                timing={'window':cursor}
                shelf=[]
            else:
                after=options.get('after',0)
                if type(after) is not int or not 0<=after<2**53:raise ValueError('invalid page')
                rows,more=status_page(con,'pending',after)
                shelf,more_shelf=status_page(con,'parked-title',after)
                edges=[page[-1]['id'] for page,extra in ((rows,more),(shelf,more_shelf)) if extra]
                if edges:
                    edge=min(edges)
                    rows=[r for r in rows if r['id']<=edge]
                    shelf=[r for r in shelf if r['id']<=edge]
                    timing={'nextAfter':edge}
                shelf=[{k:r[k] for k in ('name','bvid','evidence_type')} for r in shelf if r['evidence_type']=='标题']
            progress.pop('cursor',None)
            # A unique approved name can be supplemented but is not a new
            # concept. Expose old meaning only for independently reviewable machine entries.
            if 'review_status' in {r[1] for r in con.execute('PRAGMA table_info(memes)')}:
                index=known_names(con)
                state=maintenance_state(con)
                versions={}
                for row in rows:
                    key=term_key(row['name'])
                    matches=active_matches(index,key,state)
                    if len(matches)==1 and matches[0]['review_status']=='approved' and matches[0]['kind'] in ('梗','角色','人物','系列','其他'):
                        prior=matches[0]
                        row['existingKind']=prior['kind']
                        if key not in versions:
                            group=[r for r in rows if term_key(r['name'])==key]
                            versions[key]=autonomous_version(con,prior,state) if corroborated(con,prior['id'],key,group) else None
                        if versions[key]:
                            row['priorVersion']=versions[key]
                            row['priorMeaning']=prior['meaning']
            return {'ok':True,'available':available,**progress,**timing,'rows':rows,'shelf':shelf,'pending':len(rows),'parked':parked_count(con),'capacity':pending_capacity(used)}
        if mode!='commit':return {'ok':False,'error':'unsupported'}
        if not isinstance(payload,dict):return {'ok':False,'error':'invalid payload'}
        entries=payload.get('entries') or []
        if not isinstance(entries,list):return {'ok':False,'error':'invalid entries'}
        created=0;reviewed=0;revised=0;supplemented=0;added_sources=0
        snapshots=payload.get('observations')
        if snapshots is not None and (not isinstance(snapshots,list) or any(not isinstance(r,dict) for r in snapshots)):return {'ok':False,'error':'invalid observations'}
        expected={r.get('id'):r for r in snapshots if type(r.get('id')) is int} if snapshots is not None else None
        # Same saved capacity contract as the original MCP writer; no eviction.
        try: cap=max(10,min(2000,int(os.environ.get('BILI_MEME_MAX_ENTRIES','300'))))
        except (TypeError,ValueError): cap=300
        with con:
            con.execute('BEGIN IMMEDIATE')
            # Resolve only referenced rows, including legitimate evidence
            # beyond the status page. Recheck source snapshots in this transaction.
            ids={i for e in entries if isinstance(e,dict) and isinstance(e.get('observation_ids'),list)
                 for i in e['observation_ids'] if type(i) is int and 0<i<2**53}
            byid={}
            for i in ids:
                r=con.execute("SELECT * FROM meme_observations WHERE id=? AND status IN ('pending','parked-title')",(i,)).fetchone()
                if r and usable(r['name'],r['bvid']):byid[i]=dict(r)
            index=known_names(con)
            state=maintenance_state(con)
            proposed={}
            for e in entries:
                if isinstance(e,dict):proposed.setdefault(term_key(e.get('name')),set()).add((str(e.get('kind')),term_key(e.get('meaning')),str(e.get('revise',False))))
            for entry in entries:
                if not isinstance(entry,dict):continue
                ids=entry.get('observation_ids') or []
                if not isinstance(ids,list) or any(type(i)!=int or i not in byid for i in ids) or len(set(ids))!=len(ids):continue
                src=[byid[i] for i in ids]
                if expected is not None and any(r['id'] not in expected or any(r[k]!=expected[r['id']].get(k) for k in ('name','bvid','evidence','evidence_type','created_at')) for r in src):continue
                if len({r['bvid'] for r in src})<2:continue
                name=str(entry.get('name') or '').strip()[:48]
                sources=len({r['bvid'] for r in src})
                title_only=all(str(r['evidence_type'] or '') not in STRONG_BODY_EVIDENCE for r in src)
                if not name or name!=str(entry.get('name') or '').strip() or generic_marker(name) or (title_only and sources<3) or any(term_key(r['name'])!=term_key(name) for r in src):continue
                meaning=str(entry.get('meaning') or '').strip()[:220]
                if len(meaning)<10 or re.search(r'https?://|(?:cookie|token|password|sessdata|secret)',meaning,re.I):continue
                kind=entry.get('kind') if entry.get('kind') in ('梗','角色','人物','系列','其他') else '其他'
                now=datetime.datetime.now().astimezone().isoformat(timespec='seconds')
                key=term_key(name)
                if not key or key not in proposed:continue
                old=active_matches(index,key,state)
                if 'revise' in entry and entry['revise'] is not True:continue
                if entry.get('revise') and not old:continue
                if len(old)>1 or len(proposed[key])!=1:continue
                if old:
                    if old[0]['review_status']!='approved' or old[0]['kind']!=kind:continue
                    prior=old[0]
                    mid=prior['id']
                    if entry.get('revise'):
                        if (not expected or meaning==prior['meaning'] or meaning!=entry.get('meaning') or
                                not corroborated(con,mid,key,src)):continue
                        version=autonomous_version(con,prior,state)
                        if not version or any(expected[i].get('priorVersion')!=version for i in ids):continue
                        record_change(con,prior,'revise',now,meaning=meaning,ids=ids)
                        con.execute('UPDATE memes SET meaning=?,updated_at=? WHERE id=?',(meaning,now,mid))
                        revised+=1
                else:
                    if con.execute('SELECT COUNT(*) FROM memes').fetchone()[0]>=cap:continue
                    cur=con.execute('''INSERT INTO memes(key,name,aliases,kind,meaning,confidence,created_at,updated_at,review_status)
                        VALUES(?,?,?,?,?,?,?,?,?)''',(key,name,'',kind,meaning,'待核实',now,now,'approved'))
                    mid=cur.lastrowid;created+=1
                    index[key]=[con.execute('SELECT * FROM memes WHERE id=?',(mid,)).fetchone()]
                # An existing BV may arrive via an alias or an imported
                # archive. Reviewing that hint cannot add a second source.
                added=0
                for r in src:
                    added+=con.execute('''INSERT OR IGNORE INTO meme_sources(meme_id,bvid,evidence_type,evidence,noted_at)
                        VALUES(?,?,?,?,?)''',(mid,r['bvid'],r['evidence_type'],r['evidence'],r['created_at'])).rowcount
                    reviewed+=con.execute("UPDATE meme_observations SET status='reflected' WHERE id=? AND status IN ('pending','parked-title')",(r['id'],)).rowcount
                    byid.pop(r['id'],None)
                if old and not entry.get('revise') and added:
                    supplemented+=1
                    added_sources+=added
                # One proposal per concept per transaction.
                proposed.pop(key,None)
            restored=restore_titles(con) if reviewed else 0
            if 'offered' in payload:
                remember_pool(con,'review',dict(cursor=payload.get('cursor'),order=payload.get('order'),offered=payload['offered'],
                    considered=payload.get('considered'),proposed=payload.get('proposed'),validated=len(entries),created=created,reviewed=reviewed,
                    revised=revised,supplemented=supplemented,restored=restored))
        return {'ok':True,'created':created,'reviewed':reviewed,'revised':revised,'supplemented':supplemented,'supplementSources':added_sources}
    except sqlite3.Error as exc:
        if getattr(exc,'sqlite_errorcode',None)==sqlite3.SQLITE_FULL:
            return {'ok':False,'error':'磁盘或认知库便携备份容量不足（单库 24 MiB），事务未完成，请保留原库并检查存储。'}
        raise
    finally:con.close()

if __name__=='__main__':
    try:
        home,mode=sys.argv[1:3]
        # Reject overflow explicitly, never parse a clipped JSON prefix.
        payload=None
        if mode in ('commit','observe','list'):
            limit=65536 if mode=='commit' else 16000
            raw=sys.stdin.read(limit+1)
            if len(raw)>limit:raise ValueError('payload too large')
            payload={} if mode=='list' and not raw else json.loads(raw)
        # The Node adapter parses UTF-8. Avoid six-byte JSON escapes for
        # every CJK character while keeping stdout independent of host locale.
        sys.stdout.buffer.write(json.dumps(operate(home,mode,payload),ensure_ascii=False,separators=(',',':')).encode('utf-8'))
    except Exception as exc:print(json.dumps({'ok':False,'error':str(exc)[:180]},ensure_ascii=True))
