"""Account-scoped video history and explicit recovered-review settlement for DSH host.

Only video-actions.sqlite3 is authoritative; historical shared Markdown is not.
Does not read credentials, invoke a model or make network requests.
"""
import json
import re
import sqlite3
import sys
import time
from pathlib import Path


def load(home: str, account: str, include_owner_watches=False):
    if not re.fullmatch(r'[1-9][0-9]{0,18}', account or ''):
        return {'ok': False, 'code': 'account-not-ready', 'rows': []}
    root = Path(home).resolve()
    db = root / 'video-actions.sqlite3'
    if db.is_symlink() or not db.is_file() or db.stat().st_size > 100_000_000:
        return {'ok': False, 'code': 'selection-ledger-missing', 'rows': []}
    try:
        con = sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=2)
        try:
            # All selection, receipt and review facts must come from the same
            # SQLite snapshot; do not mix pre-approval and post-send rows.
            con.execute('BEGIN')
            selection_time = 'recorded_at_ms' if 'recorded_at_ms' in {
                r[1] for r in con.execute('PRAGMA table_info(selected_videos)')} else '0'
            observation_time = 'recorded_at_ms' if 'recorded_at_ms' in {
                r[1] for r in con.execute('PRAGMA table_info(seen_observations)')} else '0'
            selections = con.execute(f'''SELECT bvid,day,round_id,{selection_time} AS selected_at FROM selected_videos
                WHERE account=? AND status='挑中' ORDER BY day DESC,selected_at DESC,bvid LIMIT 2000''', (account,)).fetchall()
            observations = con.execute(f'''SELECT bvid,day,title,up,status,{observation_time} AS observed_at FROM seen_observations
                WHERE account=? ORDER BY day DESC,observed_at DESC,bvid LIMIT 2000''', (account,)).fetchall()
            owner_watches = []
            if include_owner_watches and con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='session_watch_receipts'").fetchone():
                kind_column = 'observation_kind' if 'observation_kind' in {r[1] for r in con.execute('PRAGMA table_info(session_watch_receipts)')} else "'watch'"
                for ident,bv,day,title,up,at,gallery,kind in con.execute(f'''SELECT observation_id,bvid,day,title,up,recorded_at_ms,visual_gallery_id,{kind_column}
                    FROM session_watch_receipts WHERE account=? ORDER BY recorded_at_ms DESC LIMIT 160''', (account,)):
                    if re.fullmatch(r'[a-f0-9]{32}', str(ident)) and re.fullmatch(r'BV[0-9A-Za-z]{10}', str(bv)):
                        owner_watches.append({'observationId':ident,'bvid':bv,'day':day,'title':str(title)[:160],'up':str(up)[:90],
                                              'observedAt':int(at or 0),'observationKind':kind if kind in ('watch','focus') else 'watch','visualGalleryId':gallery if re.fullmatch(r'[a-f0-9]{32}',str(gallery)) else ''})
            sent = {r[0] for r in con.execute('SELECT DISTINCT bvid FROM comment_receipts WHERE account=?', (account,))}
            # An old schema without this table has unknown review states.
            # A busy/corrupt existing table is a read error, not empty history.
            review_state = {}
            if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='video_comment_reviews'").fetchone():
                review_state = {r[0]: r[1] for r in con.execute(
                    'SELECT bvid,state FROM video_comment_reviews WHERE account=?', (account,))}
        finally:
            con.close()
    except sqlite3.OperationalError as exc:
        if 'locked' in str(exc).lower() or 'busy' in str(exc).lower():
            return {'ok': False, 'code': 'selection-ledger-busy', 'rows': []}
        return {'ok': False, 'code': 'selection-ledger-unavailable', 'rows': []}
    except (OSError, sqlite3.Error):
        return {'ok': False, 'code': 'selection-ledger-unavailable', 'rows': []}
    selected = {str(bv): (str(day), str(round_id), int(at or 0)) for bv, day, round_id, at in selections}
    observed = {}
    for bv, day, title, up, status, at in observations:
        if re.fullmatch(r'BV[0-9A-Za-z]{10}', str(bv)):
            observed[str(bv)] = {'day': str(day), 'title': str(title)[:160],
                                  'up': str(up)[:90], 'status': str(status)[:90],
                                  'observedAt': int(at or 0)}
    rows = []
    for bv in dict.fromkeys(list(selected) + list(observed)):
        if not re.fullmatch(r'BV[0-9A-Za-z]{10}', bv):
            continue
        picked = bv in selected
        day, round_id, selected_at = selected.get(bv, ('', '', 0))
        obs = observed.get(bv, {})
        rows.append({'bvid': bv, 'day': day if picked else obs.get('day', ''),
                     'roundId': round_id if picked else '', 'picked': picked,
                     'observedAt': selected_at if picked and selected_at else obs.get('observedAt', 0),
                     'autonomousSelected': picked, 'delivered': bv in sent,
                     'commented': bv in sent, 'reviewState': review_state.get(bv,''),
                     'selectedAt': selected_at, 'title': obs.get('title', ''),
                     'up': obs.get('up', ''), 'status': '挑中' if picked else obs.get('status', '看过'),
                     'url': 'https://www.bilibili.com/video/' + bv})
    return {'ok': True, 'rows': rows[:2000], **({'ownerWatches':owner_watches} if owner_watches else {})}


def selection_day_count(home: str, account: str, day: str):
    """Exact day count, separate from the bounded selection/observation menu."""
    if not re.fullmatch(r'[1-9][0-9]{0,18}', account or '') or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day or ''):
        return {'ok': False, 'code': 'account-or-day-not-ready'}
    db = Path(home).resolve() / 'video-actions.sqlite3'
    try:
        if db.is_symlink() or not db.is_file() or db.stat().st_size > 100_000_000:
            return {'ok': False, 'code': 'selection-ledger-missing'}
        con = sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=2)
        try:
            count = con.execute("""SELECT COUNT(DISTINCT bvid) FROM selected_videos
                WHERE account=? AND day=? AND status='挑中' AND length(bvid)=12
                AND substr(bvid,1,2)='BV' AND substr(bvid,3) NOT GLOB '*[^0-9A-Za-z]*'""",
                (account, day)).fetchone()[0]
            return {'ok': True, 'count': count}
        finally:
            con.close()
    except (OSError, sqlite3.Error):
        return {'ok': False, 'code': 'selection-ledger-unavailable'}


def settle_recovered_review(home: str, account: str, bv: str, selected_at: int, decision: str):
    """Commit the existing Life final decision before the host returns it.

    This is not a send receipt or a new grant. Only the exact still-pending
    recovery row may be changed; never create or reopen a review. The original
    24h eligibility and absence of receipts are checked in the write transaction.
    """
    if (not re.fullmatch(r'[1-9][0-9]{0,18}', account or '') or
            not re.fullmatch(r'BV[0-9A-Za-z]{10}', bv or '') or
            decision not in ('want', 'pass') or selected_at <= 0):
        return {'ok': False, 'code': 'comment-review-not-current'}
    db = Path(home).resolve() / 'video-actions.sqlite3'
    try:
        if db.is_symlink() or not db.is_file() or db.stat().st_size > 100_000_000:
            return {'ok': False, 'code': 'selection-ledger-missing'}
        con = sqlite3.connect(db.as_uri() + '?mode=rw', uri=True, timeout=2)
        try:
            with con:
                con.execute('BEGIN IMMEDIATE')
                now = int(time.time() * 1000)
                cur = con.execute("""UPDATE video_comment_reviews SET state=?,updated_at_ms=?
                    WHERE account=? AND bvid=? AND state='pending'
                    AND EXISTS (SELECT 1 FROM selected_videos s
                        WHERE s.account=? AND s.bvid=? AND s.status='挑中'
                        AND s.recorded_at_ms=? AND s.recorded_at_ms BETWEEN ? AND ?)
                    AND NOT EXISTS (SELECT 1 FROM comment_receipts c WHERE c.account=? AND c.bvid=?)""",
                    ('approved' if decision == 'want' else 'passed', now, account, bv,
                     account, bv, selected_at, now - 86_400_000, now, account, bv))
                changed = cur.rowcount == 1
                if not changed:
                    con.rollback()
            # Only report success AFTER the transaction committed.
            return {'ok': True} if changed else {'ok': False, 'code': 'comment-selection-preexisting'}
        finally:
            con.close()
    except (OSError, sqlite3.Error):
        return {'ok': False, 'code': 'selection-ledger-unavailable'}


if __name__ == '__main__':
    try:
        if len(sys.argv) == 7 and sys.argv[3] == 'settle-recovered-review':
            result = settle_recovered_review(sys.argv[1], sys.argv[2], sys.argv[4], int(sys.argv[5]), sys.argv[6])
        elif len(sys.argv) == 5 and sys.argv[3] == 'selection-day-count':
            result = selection_day_count(sys.argv[1], sys.argv[2], sys.argv[4])
        else:
            result = load(sys.argv[1], sys.argv[2], len(sys.argv)==4 and sys.argv[3]=='owner-watches') if len(sys.argv) in (3,4) else {'ok': False, 'rows': []}
    except Exception:
        result = {'ok': False, 'code': 'selection-ledger-unavailable', 'rows': []}
    # Node reads stdout as UTF-8. On Windows, Python stdout may use cp936/GBK;
    # ASCII-escaped JSON preserves every Unicode title even when the pipe encoding
    # is not UTF-8, and also handles characters outside the console code page.
    print(json.dumps(result, ensure_ascii=True))
