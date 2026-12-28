#!/usr/bin/env python3
"""Fixed-path cross-video meme evidence review. No network or AI access."""
import json,sqlite3,sys,re,datetime,os,unicodedata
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
STRONG_BODY_EVIDENCE={'字幕','评论','弹幕','简介','其他文字'}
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
    for row in con.execute('SELECT id,key,name,aliases,kind,review_status FROM memes'):
        for k in names_of(row):index.setdefault(k,[]).append(row)
    return index

# Existing pending-pool admission limit. It is separate from the configured
# capacity for confirmed entries; keep admission and the readout identical.
PENDING_CAPACITY=300


def pending_capacity(used):
    return {'used':used,'limit':PENDING_CAPACITY,'remaining':max(0,PENDING_CAPACITY-used)}


def pending_rows(con):
    # Project old databases without changing a single row on a status read.
    rows=[]
    for r in con.execute("SELECT * FROM meme_observations WHERE status='pending' ORDER BY id"):
        if r['evidence_type']=='标题' and generic_marker(r['name']):continue
        rows.append(dict(r))
        if len(rows)==PENDING_CAPACITY:break
    return rows

def archive_markers(con):
    # Only run inside an authorized observation transaction. Preserve source,
    # id and observation time. Reuse literal quotations, never infer meanings.
    old=con.execute("SELECT * FROM meme_observations WHERE status='pending' AND evidence_type='标题' ORDER BY id").fetchall()
    markers=[r for r in old if generic_marker(r['name'])]
    con.executemany("UPDATE meme_observations SET status='ignored-title' WHERE id=?",[(r['id'],) for r in markers])
    return markers

def observe(con,payload):
    videos=payload.get('videos') if isinstance(payload,dict) else None
    if not isinstance(videos,list):return {'ok':False,'error':'invalid videos'}
    added=0;duplicates=0;capacity_blocked=0
    with con:
        con.execute('BEGIN IMMEDIATE')
        markers=archive_markers(con)
        count=con.execute("SELECT COUNT(*) FROM meme_observations WHERE status='pending'").fetchone()[0]
        # Only the submitted BVs are relevant, including already reflected terms.
        seen={}
        for item in videos[:15]:
            bv=str(item.get('bvid') or '') if isinstance(item,dict) else ''
            title=item.get('title') if isinstance(item,dict) else None
            if not BV.fullmatch(bv) or not isinstance(title,str) or len(title)>250:continue
            evidence=re.sub(r'[\x00-\x1f\x7f-\x9f]',' ',title)[:160]
            kind='标题'
            if 'hint' in item:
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
                    duplicates+=1
                    continue
                seen[bv].add(key)
                if count+added>=PENDING_CAPACITY:
                    capacity_blocked+=1
                    continue
                now=datetime.datetime.now().astimezone().isoformat(timespec='seconds')
                before=con.total_changes
                con.execute('INSERT OR IGNORE INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,?,?)',
                    (name,bv,evidence,kind,now))
                added+=con.total_changes-before
        recovered=0
        for r in markers:
            if not BV.fullmatch(r['bvid']):continue
            for name in title_candidates(r['evidence']):
                if count+added+recovered>=PENDING_CAPACITY:break
                recovered+=con.execute("INSERT OR IGNORE INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题',?)",
                    (name,r['bvid'],r['evidence'],r['created_at'])).rowcount
    return {'ok':True,'added':added,'recovered':recovered,'pending':count+added+recovered,
            'duplicates':duplicates,'capacityBlocked':capacity_blocked,
            'capacity':pending_capacity(count+added+recovered)}

def operate(home,mode,payload=None):
    home=Path(home).resolve();file=home/'meme-memory.sqlite3'
    if file.is_symlink():return {'ok':False,'error':'unsafe database path'}
    if not file.exists() and mode!='observe':return {'ok':True,'rows':[],'pending':0,**({'capacity':pending_capacity(0)} if mode=='list' else {})}
    if mode=='observe' and not file.exists():home.mkdir(parents=True,exist_ok=True)
    con=sqlite3.connect(file,timeout=8);con.row_factory=sqlite3.Row
    try:
        init_db(con)
        if mode=='observe':return observe(con,payload)
        if mode=='list':
            # Count actual occupied slots and project candidates in one read
            # snapshot. Old markers can occupy capacity without being usable.
            con.execute('BEGIN')
            used=con.execute("SELECT COUNT(*) FROM meme_observations WHERE status='pending'").fetchone()[0]
            rows=pending_rows(con)
            # A unique approved name can be supplemented but is not a new
            # concept. Never project old text, aliases or rejected entries.
            if 'review_status' in {r[1] for r in con.execute('PRAGMA table_info(memes)')}:
                index=known_names(con)
                for row in rows:
                    matches=index.get(term_key(row['name']),[])
                    if len(matches)==1 and matches[0]['review_status']=='approved' and matches[0]['kind'] in ('梗','角色','人物','系列','其他'):
                        row['existingKind']=matches[0]['kind']
            return {'ok':True,'rows':rows,'pending':len(rows),'capacity':pending_capacity(used)}
        if mode!='commit':return {'ok':False,'error':'unsupported'}
        if not isinstance(payload,dict):return {'ok':False,'error':'invalid payload'}
        entries=payload.get('entries') or []
        if not isinstance(entries,list) or len(entries)>3:return {'ok':False,'error':'too many entries'}
        created=0;reviewed=0
        snapshots=payload.get('observations')
        if snapshots is not None and (not isinstance(snapshots,list) or any(not isinstance(r,dict) for r in snapshots)):return {'ok':False,'error':'invalid observations'}
        expected={r.get('id'):r for r in snapshots if type(r.get('id')) is int} if snapshots is not None else None
        # Same saved capacity contract as the original MCP writer; no eviction.
        try: cap=max(10,min(2000,int(os.environ.get('BILI_MEME_MAX_ENTRIES','300'))))
        except (TypeError,ValueError): cap=300
        with con:
            con.execute('BEGIN IMMEDIATE')
            byid={r["id"]:r for r in pending_rows(con)}
            index=known_names(con)
            proposed={}
            for e in entries:
                if isinstance(e,dict):proposed.setdefault(term_key(e.get('name')),set()).add((str(e.get('kind')),term_key(e.get('meaning'))))
            for entry in entries:
                if not isinstance(entry,dict):continue
                ids=entry.get('observation_ids') or []
                if not isinstance(ids,list) or len(ids)>12 or any(type(i)!=int or i not in byid for i in ids) or len(set(ids))!=len(ids):continue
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
                old=index.get(key,[])
                if len(old)>1 or len(proposed[key])!=1:continue
                if old:
                    if old[0]['review_status']!='approved' or old[0]['kind']!=kind:continue
                    mid=old[0]['id']
                else:
                    if con.execute('SELECT COUNT(*) FROM memes').fetchone()[0]>=cap:continue
                    cur=con.execute('''INSERT INTO memes(key,name,aliases,kind,meaning,confidence,created_at,updated_at,review_status)
                        VALUES(?,?,?,?,?,?,?,?,?)''',(key,name,'',kind,meaning,'待核实',now,now,'approved'))
                    mid=cur.lastrowid;created+=1
                    index[key]=[dict(id=mid,kind=kind,review_status='approved')]
                for r in src:
                    con.execute('''INSERT OR IGNORE INTO meme_sources(meme_id,bvid,evidence_type,evidence,noted_at)
                        VALUES(?,?,?,?,?)''',(mid,r['bvid'],r['evidence_type'],r['evidence'],r['created_at']))
                    reviewed+=con.execute("UPDATE meme_observations SET status='reflected' WHERE id=? AND status='pending'",(r['id'],)).rowcount
                    byid.pop(r['id'],None)
        return {'ok':True,'created':created,'reviewed':reviewed}
    finally:con.close()

if __name__=='__main__':
    try:
        home,mode=sys.argv[1:3]
        # A commit carries up to 35 original snapshots as well as 3 entries.
        # Reject overflow explicitly, never parse a clipped JSON prefix.
        payload=None
        if mode in ('commit','observe'):
            limit=65536 if mode=='commit' else 16000
            raw=sys.stdin.read(limit+1)
            if len(raw)>limit:raise ValueError('payload too large')
            payload=json.loads(raw)
        print(json.dumps(operate(home,mode,payload),ensure_ascii=True))
    except Exception as exc:print(json.dumps({'ok':False,'error':str(exc)[:180]},ensure_ascii=True))
