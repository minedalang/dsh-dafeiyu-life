"""SQLite portable backups in memory; never depends on %TEMP%, TMP, or tempfile.

Only allowlisted local ledgers are included. sqlite3.backup() produces a
consistent snapshot while the database is in use; serialize()/deserialize()
exchange bytes without writing any intermediate file to disk.
"""
import base64
import json
from pathlib import Path
import sqlite3
import stat
import sys

DBS = ('meme-memory.sqlite3', 'public-comment-quota.sqlite3', 'video-actions.sqlite3', 'dynamic-sync/dynamic-limit.sqlite3', 'daily-dynamic/publish-quota.sqlite3')
MAX_SQLITE_SIZE = 24 * 1024 * 1024


def checked_root(root):
    root = Path(root).resolve()
    if not root.is_dir():
        raise ValueError('数据目录不存在')
    return root


def checked_node(path, *, directory=False):
    # Match the existing portable JSON backup boundary: an existing linked
    # or special node is not missing. Windows junctions are reparse points.
    try:
        info = path.lstat()
    except FileNotFoundError:
        return False
    if (stat.S_ISLNK(info.st_mode) or
            getattr(info, 'st_file_attributes', 0) & getattr(stat, 'FILE_ATTRIBUTE_REPARSE_POINT', 0) or
            (not stat.S_ISDIR(info.st_mode) if directory else
             not stat.S_ISREG(info.st_mode) or info.st_nlink != 1)):
        raise ValueError(f'SQLite 备份路径存在链接或非普通节点：{path.name}')
    return True


def checked_database(root, name):
    path = root / name
    parent = root
    for segment in Path(name).parts[:-1]:
        parent = parent / segment
        if not checked_node(parent, directory=True):
            return path, False
    present = checked_node(path)
    for suffix in ('-wal', '-shm', '-journal'):
        checked_node(path.with_name(path.name + suffix))
    return path, present


def snapshot(root, name):
    src, present = checked_database(root, name)
    if not present:
        return None
    with sqlite3.connect(src.as_uri() + '?mode=ro', uri=True, timeout=10) as conn:
        with sqlite3.connect(':memory:') as dest:
            conn.backup(dest, pages=128, sleep=0.1)
            data = dest.serialize()
    if len(data) > MAX_SQLITE_SIZE:
        raise ValueError(f'SQLite 数据库过大：{src.name}')
    return base64.b64encode(data).decode('ascii')


def export(root):
    return {p: value for p in DBS if (value := snapshot(root, p)) is not None}


def restore(root, encoded):
    if not isinstance(encoded, dict) or any(p not in DBS for p in encoded):
        raise ValueError('备份数据库列表不合法')
    pending = []
    # Preflight every destination before any write, including SQLite sidecars.
    for name in encoded:
        checked_database(root, name)
    for name, value in encoded.items():
        if not isinstance(value, str) or len(value) > MAX_SQLITE_SIZE * 2:
            raise ValueError('SQLite 备份格式或体积不合法')
        data = base64.b64decode(value, validate=True)
        if not data.startswith(b'SQLite format 3\x00') or len(data) > MAX_SQLITE_SIZE:
            raise ValueError('SQLite 数据文件格式不合法')
        source = sqlite3.connect(':memory:')
        try:
            source.deserialize(data)
            check = source.execute('PRAGMA quick_check').fetchone()
            if not check or check[0] != 'ok':
                raise ValueError('SQLite 备份完整性校验失败')
            pending.append((name, source))
        except Exception:
            source.close()
            raise
    try:
        # All sources checked before touching an existing user database.
        for name, source in pending:
            dst, _ = checked_database(root, name)
            dst.parent.mkdir(parents=True, exist_ok=True)
            checked_database(root, name)
            with sqlite3.connect(dst, timeout=10) as target:
                source.backup(target, pages=128, sleep=0.1)
    finally:
        for _, source in pending:
            source.close()
    return len(pending)


def main():
    action, root_arg = sys.argv[1:3]
    root = checked_root(root_arg)
    if action == 'export':
        result = {'ok': True, 'sqlite': export(root)}
    elif action == 'restore':
        data = json.load(sys.stdin)
        result = {'ok': True, 'count': restore(root, data.get('sqlite', {}))}
    else:
        raise ValueError('无效动作')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(json.dumps({'ok': False, 'error': str(exc)[:350]}, ensure_ascii=False))
        sys.exit(1)
