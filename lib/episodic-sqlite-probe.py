"""Offline fallback validation; scratch or memory only; no text output."""
import json
import sqlite3
import sys
from pathlib import Path


def check(db, data, expected):
    if db.execute('SELECT body FROM episodic_meta').fetchone() != (data['metadata'],):
        raise ValueError('metadata mismatch')
    if db.execute('SELECT id,position,body FROM episodic_rows ORDER BY position').fetchall() != expected:
        raise ValueError('row mismatch')
    if db.execute('PRAGMA integrity_check').fetchone() != ('ok',):
        raise ValueError('integrity check failed')


def main():
    data = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    expected = [(r['id'], r['position'], r['body']) for r in data['rows']]
    path = sys.argv[1]
    db = sqlite3.connect(path)
    try:
        with db:
            db.execute('PRAGMA secure_delete=ON')
            db.execute('CREATE TABLE episodic_meta (singleton INTEGER PRIMARY KEY CHECK(singleton=1), body TEXT NOT NULL)')
            db.execute('CREATE TABLE episodic_rows (id TEXT PRIMARY KEY, position INTEGER NOT NULL, body TEXT NOT NULL)')
            db.execute('INSERT INTO episodic_meta VALUES (1, ?)', (data['metadata'],))
            db.executemany('INSERT INTO episodic_rows VALUES (?, ?, ?)', expected)
            check(db, data, expected)
    finally:
        db.close()
    if path != ':memory:':
        db = sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro', uri=True)
        try:
            check(db, data, expected)
        finally:
            db.close()
    print(json.dumps({'ok': True, 'count': data['expandedCount'], 'rows': len(expected)}))


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # No traceback with private inputs.
        print('SQLite preflight failed', file=sys.stderr)
        sys.exit(1)
