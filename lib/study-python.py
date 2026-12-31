"""One disposable, offline CPython process. No project bytes before confinement."""
import collections, csv, datetime, decimal, fractions, functools, io, itertools
import ctypes, errno, json, math, os, random, re, resource, statistics, sys
import socket, signal, heapq, bisect, string, textwrap, colorsys, cmath, array


def confine():
    if sys.platform != 'linux' or os.geteuid() == 0:
        raise RuntimeError('needs unprivileged Linux')
    os.chdir('/')
    os.environ.clear()
    os.closerange(3, 2**31 - 1)
    for key, limit in [(resource.RLIMIT_CORE, 0), (resource.RLIMIT_FSIZE, 0),
                       (resource.RLIMIT_AS, 128 * 1024**2), (resource.RLIMIT_CPU, 2)]:
        resource.setrlimit(key, (limit, limit))
    signal.alarm(5)
    lib = ctypes.CDLL('libseccomp.so.2')
    lib.seccomp_init.restype = ctypes.c_void_p
    policy = ctypes.c_void_p(lib.seccomp_init(0x00050000 | errno.EPERM))
    if not policy or ctypes.CDLL(None).prctl(38, 1, 0, 0, 0):
        raise RuntimeError('no filter')
    # No path lookup, sockets, process creation, signal changes, timers or exec.
    for name in ('read write close exit exit_group brk mmap munmap mremap '
                 'madvise futex getrandom clock_gettime rt_sigreturn').split():
        number = lib.seccomp_syscall_resolve_name(name.encode('ascii'))
        if number < 0 or lib.seccomp_rule_add(policy, 0x7fff0000, number, 0):
            raise RuntimeError('bad rule')
    if lib.seccomp_load(policy):
        raise RuntimeError('load failed')
    for probe in (lambda: os.open('/', os.O_RDONLY), socket.socket, os.getppid):
        try:
            value = probe()
        except PermissionError:
            continue
        # CPython returns -EPERM directly for getppid.
        if probe is not os.getppid or value != -1:
            raise RuntimeError('restriction missing')


try:
    confine()
except BaseException:
    os._exit(70)
os.write(2, b'ready\n')
try:
    payload = json.loads(sys.stdin.buffer.read(32768))
    env = {'__name__': '__main__', 'files': payload['files'], 'outputs': {}}
    exec(compile(payload['code'], 'main.py', 'exec'), env)
    sys.stdout.flush()
    if env['outputs']:
        os.write(2, b'files:' + json.dumps(env['outputs'], ensure_ascii=False).encode('utf-8'))
except BaseException as error:
    line = getattr(error, 'lineno', None)
    tb = error.__traceback__
    while tb:
        if tb.tb_frame.f_code.co_filename == 'main.py':
            line = tb.tb_lineno
        tb = tb.tb_next
    os.write(2, ('%s:%s' % (type(error).__name__, line or 0)).encode())
    os._exit(71)
os._exit(0)
