#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
asr.py —— 把一条 B站 视频（或本地音视频文件）转成文字。
给"这个视频没有字幕、但又值得判断"的情况用。

用法（在插件的 ASR 环境里跑）：
    .venv-asr/Scripts/python.exe asr.py BV1xxxxxxxxx          # Windows
    .venv-asr/bin/python       asr.py https://www.bilibili.com/video/BV1xx
    .venv-asr/Scripts/python.exe asr.py D:\\some\\clip.mp4 -o out.txt
    …还可以加 --model small / --model medium 换模型（默认 small）

设计上的两个要点：
  ① **模型走国内镜像**（HF_ENDPOINT=hf-mirror.com）—— 否则 HuggingFace 拉不动
  ② **音频不落盘到别处**：yt-dlp 下到临时目录，转写完就随系统清理
"""
from contextlib import contextmanager
import argparse
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import shutil
import subprocess
import secrets
import time
from types import SimpleNamespace

# ⭐ Windows 上 Python 默认按 GBK 编/解码标准输出 —— 中文或 emoji 打进管道会直接炸
#    （有用户反馈装依赖 / 跑转写时报 UnicodeDecodeError 或乱码）⇒ 这里钉死 UTF-8
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

# ⚠️ 临时目录必须待在家目录里：值班那一轮跑在沙箱里（只允许写工作区/cwd），
#    yt-dlp 默认往 %TEMP% 写、会被直接拒掉（2026-10-14 在主人机器上实证：
#    yt_dlp DownloadError: unable to open for writing: [Errno 13] Permission denied）
_HOME = os.path.dirname(os.path.abspath(__file__))
_TMP = os.path.join(os.environ.get('DSH_MEDIA_CACHE_HOME') or _HOME, 'tmp', 'asr')
try:
    os.makedirs(_TMP, exist_ok=True)
    tempfile.tempdir = _TMP
except Exception:
    pass

# ⭐ 必须在 import faster_whisper **之前**设好，否则它已经去连 HuggingFace 了
os.environ.setdefault('HF_ENDPOINT', 'https://hf-mirror.com')
# 模型缓存放本脚本所在目录（= 插件家）：默认的 ~/.cache 在本机拒绝写入
os.environ.setdefault('HF_HOME', os.path.join(os.path.dirname(os.path.abspath(__file__)), '.hf-cache'))
# HuggingFace 新版存储（Xet）国内镜像不代理 ⇒ 关掉它，走老 CDN 通道（否则 401）
os.environ.setdefault('HF_HUB_DISABLE_XET', '1')


def to_url(target: str) -> str:
    t = target.strip()
    if t.upper().startswith('BV') and len(t) <= 20:
        return 'https://www.bilibili.com/video/' + t
    return t


def _observed_ytdlp(base):
    """Observe only this downloader's urlopen boundary, never response bodies.

    A call may hide redirects/backend retries. This is not a wire-level count.
    Missing telemetry (standalone scripts, unverified scope) is a no-op.
    """
    try:
        from shared_read_budget import capture_asr_http_observer
        begin = capture_asr_http_observer()
    except Exception:
        return base

    def status_of(value):
        try:
            status = getattr(value, 'status', None)
            if type(status) is not int:
                status = getattr(getattr(value, 'response', None), 'status', None)
            return status if type(status) is int else None
        except Exception:
            return None

    def is_http_request(req):
        # The downloader also supports non-HTTP schemes. Inspect the scheme
        # in memory only; never keep the URL or count an opaque/local request.
        try:
            from urllib.parse import urlsplit
            url = req if isinstance(req, str) else getattr(req, 'url', None)
            if not isinstance(url, str): url = getattr(req, 'full_url', None)
            return isinstance(url, str) and urlsplit(url).scheme.lower() in ('http', 'https')
        except Exception:
            return False

    class ObservedYoutubeDL(base):
        def urlopen(self, *args, **kwargs):
            req = args[0] if args else kwargs.get('req')
            if not is_http_request(req):
                return super().urlopen(*args, **kwargs)
            finish = begin()
            status = None
            try:
                response = super().urlopen(*args, **kwargs)
                status = status_of(response)
                return response
            except Exception as error:
                status = status_of(error)
                raise
            finally:
                finish(status=status)

    return ObservedYoutubeDL


def _source_cid(value):
    # Use the same bounded decimal representation as the video evidence layer.
    if type(value) is int:
        value = str(value) if 0 < value < 10**20 else None
    return value if isinstance(value, str) and re.fullmatch(r'[1-9][0-9]{0,19}', value) else None


def _capture_bili_source(ydl):
    """Observe the existing BiliBili extractor's same-entry CID argument.

    The ordinary extractor supplies the CID to extract_subtitles even when
    subtitle download is disabled. Do not enable subtitles, inspect signed
    URLs, request additional metadata, or infer a CID from a part number.
    Unknown extractor versions simply leave this optional evidence absent.
    """
    seen = set()
    try:
        extractor = ydl.get_info_extractor('BiliBili')
        original = extractor.extract_subtitles
        def observed(*args, **kwargs):
            result = original(*args, **kwargs)
            video_id = args[0] if args else kwargs.get("video_id")
            cid = args[1] if len(args) > 1 else kwargs.get("cid")
            if isinstance(video_id, str) and re.fullmatch(r'BV[0-9A-Za-z]{10}', video_id):
                seen.add((video_id, _source_cid(cid)))
            return result
        extractor.extract_subtitles = observed
    except Exception:
        # Optional instrumentation must not block the existing download.
        pass
    return seen


def _downloaded_source_cid(info, seen, expected_bvid):
    # Only the completed single-entry download can consume the observation.
    # A playlist, unrelated redirect, conflicting CID or absent capture is
    # not proof, but does not invalidate otherwise useful transcribed text.
    if not isinstance(info, dict) or info.get('extractor_key') != 'BiliBili' or info.get('_type', 'video') != 'video' or info.get('entries') is not None:
        return None
    if not isinstance(expected_bvid, str) or not re.fullmatch(r'BV[0-9A-Za-z]{10}', expected_bvid):
        return None
    selected = info.get('id')
    if not isinstance(selected, str) or not re.fullmatch(re.escape(expected_bvid) + r'(?:_p[1-9][0-9]*)?', selected):
        return None
    if len(seen) != 1:
        return None
    bv, cid = next(iter(seen))
    return cid if bv == expected_bvid else None


def fetch_audio(url: str, tmp: str, tag: str, *, observe=False, provenance=None) -> str:
    """用 yt-dlp 把音频拉下来（B站 是 DASH 音视频分离，取 bestaudio 即可，不需要 ffmpeg 合并）"""
    from yt_dlp import YoutubeDL
    opts = {
        'format': 'bestaudio/best',
        'outtmpl': os.path.join(tmp, tag + '.%(ext)s'),   # ⭐ 用 BV 号当文件名：固定名会和别的轮次撞车（踩过）
        'paths': {'home': tmp, 'temp': tmp},   # 别让 yt-dlp 往 %TEMP% 写（沙箱会拒）
        'cachedir': False,                      # 顺手别去动用户目录里的缓存
        # ⭐ nopart：不写 .part 再改名，直接落最终文件。
        #    沙箱里"新建文件 + 改名"会被拒，而这条能绕开（2026-10-14 值班那一轮自己试出来的）
        'nopart': True,
      # [2026-10-20 · 参考社区 PR #23] 进度条默认打到 stdout ⇒ 调用方"stdout 非空=成功"恒真 ✗
      #   我们是读文件走的，把进度关掉，别污染输出
      'noprogress': True,
        'quiet': True,
        'no_warnings': True,
        'noplaylist': True,
        'socket_timeout': 20,
        'retries': 2,
        'fragment_retries': 2,
        'http_headers': {
            'Referer': 'https://www.bilibili.com',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        },
    }
    downloader = _observed_ytdlp(YoutubeDL) if observe else YoutubeDL
    with downloader(opts) as ydl:
        seen = _capture_bili_source(ydl) if provenance is not None else set()
        info = ydl.extract_info(url, download=True)
        filename = ydl.prepare_filename(info)
        if provenance is not None:
            provenance.pop('cid', None)
            expected = url.removeprefix('https://www.bilibili.com/video/')
            cid = _downloaded_source_cid(info, seen, expected)
            if cid:
                provenance['cid'] = cid
        return filename


# Full-duration ASR is the default, including videos longer than eight minutes.
# An operator-only environment override may opt into representative clips.
# Full-audio-attempt means audio was submitted to ASR; it is NOT a claim
# of understanding every sentence or watching the complete video.
LONG_ASR_THRESHOLD_SECONDS = 8 * 60
LONG_ASR_SAMPLE_WINDOWS = 3
LONG_ASR_WINDOW_SECONDS = 60


def _audio_duration(src):
    """Probe local audio only; never pass a URL or model-supplied command."""
    ffprobe = shutil.which('ffprobe')
    if not ffprobe:
        return None
    try:
        result = subprocess.run([ffprobe, '-v', 'error', '-show_entries',
            'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', src],
            stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=12, **_hidden_windows_child())
        value = float(result.stdout.strip()) if result.returncode == 0 else 0
        return value if math.isfinite(value) and 3 <= value <= 4 * 3600 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        return None


def _clip_windows(duration):
    """Three separated bounded windows, with original video timeline offsets."""
    if not isinstance(duration, (int, float)) or not math.isfinite(duration) or duration < LONG_ASR_THRESHOLD_SECONDS:
        return []
    span = LONG_ASR_WINDOW_SECONDS
    centers = (span / 2, duration / 2, duration - span / 2)
    windows = [(round(max(0., min(duration-span, c-span/2)), 3), span) for c in centers]
    # Do not unintentionally duplicate a clip near the threshold.
    return list(dict.fromkeys(windows))


@contextmanager
def _open_audio(src):
    """Open local bytes only. No external references or URL protocols."""
    import av
    with open(src, 'rb') as data, av.open(data, options={'protocol_whitelist': 'pipe',
            'enable_drefs': '0', 'use_absolute_path': '0'}) as media:
        yield media


def _pcm16(src, *, start=0, length=None):
    """Mono 16 kHz PCM. Preserve the first sample's position after a keyframe seek."""
    import av
    from io import BytesIO
    with _open_audio(src) as media:
        stream = media.streams.audio[0]
        origin = stream.start_time or 0
        if start:
            media.seek(origin + int(start / stream.time_base), stream=stream, backward=True)
        converter = av.AudioResampler(format='s16', layout='mono', rate=16000)
        output = BytesIO()
        skip = None
        limit = None if length is None else round(length * 16000) * 2

        def append(frame):
            nonlocal skip
            for block in converter.resample(frame):
                raw = bytes(block.planes[0])[:block.samples * 2]
                drop = min(len(raw), skip)
                skip -= drop
                output.write(raw[drop:])

        for frame in media.decode(stream):
            if skip is None:
                skip = 0
                if start:
                    if frame.pts is None:
                        raise ValueError('missing audio timeline')
                    offset = float(frame.pts * frame.time_base - origin * stream.time_base)
                    skip = round((start - offset) * 16000) * 2
                    if skip < 0:
                        raise ValueError('incomplete audio window')
            frame.pts = None
            append(frame)
            if limit and output.tell() >= limit:
                break
        if skip is None:
            raise ValueError('empty audio stream')
        append(None)
        if limit and output.tell() < limit:
            raise ValueError('incomplete audio window')
        return output.getbuffer()[:limit]


def _pyav_audio_windows(src, tmp, tag):
    import av
    import wave
    with _open_audio(src) as media:
        stream = media.streams.audio[0]
        duration = (float(stream.duration * stream.time_base) if stream.duration
                    else (media.duration or 0) / av.time_base)
    windows = _clip_windows(duration)
    if not windows or duration > 4 * 3600:
        return None
    samples = []
    for i, (start, length) in enumerate(windows):
        out = os.path.join(tmp, tag + '.sample%d.wav' % i)
        pcm = _pcm16(src, start=start, length=length)
        with wave.open(out, 'wb') as writer:
            writer.setparams((1, 2, 16000, 0, 'NONE', ''))
            writer.writeframes(pcm)
        samples.append((out, start, length))
    return {'duration':duration, 'samples':samples, 'windows':windows}


def _sample_audio_windows(src, tmp, tag):
    """Return safe local WAV excerpts, or None if sampling cannot be used.

    Missing FFmpeg/probe falls back to the existing full transcription rather
    than pretending the model heard an unknown number of seconds.
    """
    # Fail toward full ASR on unknown config: a sample must be explicitly chosen.
    if os.environ.get('BILI_ASR_LONG_VIDEO_MODE', 'full').strip().lower() != 'sample':
        return None
    ffmpeg = shutil.which('ffmpeg')
    if os.environ.get('BILI_DSHM_INTERNAL_STDIO') == '1' and (not ffmpeg or not shutil.which('ffprobe')):
        try:
            return _pyav_audio_windows(src, tmp, tag)
        except (ImportError, OSError, ValueError, TypeError, IndexError, RuntimeError):
            return None  # Original full-audio fallback, never partial sample evidence.
    duration = _audio_duration(src)
    windows = _clip_windows(duration)
    if not ffmpeg or not windows:
        return None
    samples = []
    try:
        for i, (start, length) in enumerate(windows):
            out = os.path.join(tmp, tag + '.sample%d.wav' % i)
            result = subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error',
                '-nostdin', '-ss', str(start), '-i', src, '-t', str(length),
                '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-y', out],
                stdin=subprocess.DEVNULL, capture_output=True, timeout=35, **_hidden_windows_child())
            if result.returncode != 0 or not os.path.isfile(out) or os.path.getsize(out) < 512:
                return None
            samples.append((out, start, length))
        return {'duration':duration,'samples':samples,'windows':windows}
    except (OSError, subprocess.SubprocessError):
        return None


def _hidden_windows_child():
    if os.name != 'nt':
        return {}
    options={'creationflags': getattr(subprocess, 'DETACHED_PROCESS', 0) or getattr(subprocess, 'CREATE_NO_WINDOW', 0)}
    if hasattr(subprocess, 'STARTUPINFO'):
        startup=subprocess.STARTUPINFO()
        startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startup.wShowWindow=0
        options['startupinfo']=startup
    return options


def _offset_segments(segments, offset):
    """Whisper clip-relative seconds become truthful original-audio seconds."""
    for item in segments:
        start, end = getattr(item, 'start', None), getattr(item, 'end', None)
        yield SimpleNamespace(text=getattr(item, 'text', ''),
            start=(start + offset) if isinstance(start, (int,float)) else None,
            end=(end + offset) if isinstance(end, (int,float)) else None)


def _asr_receipt(bvid, pieces, *, sampling=None, cid=None):
    """Keep only explicitly timed Whisper spans; never infer time from plain text."""
    rows = []
    text_parts = []
    for part in pieces:
        body = ' '.join(str(getattr(part, 'text', '') or '').split())
        if not body:
            continue
        text_parts.append(body)
        a, b = getattr(part, 'start', None), getattr(part, 'end', None)
        if (type(a) in (int, float) and type(b) in (int, float)
            and math.isfinite(a) and math.isfinite(b) and 0 <= a < b <= 43200):
            rows.append({'startSeconds': round(a, 3), 'endSeconds': round(b, 3),
                         'text': body[:180]})
        if len(text_parts) >= 2500:
            break
    if len(rows) > 160:
        rows = [rows[round(i * (len(rows) - 1) / 159)] for i in range(160)]
    result = {'bvid': bvid, 'source': 'local-asr', 'asr_evidence': 'faster-whisper-machine-transcript',
            'text': ' '.join(text_parts)[:12000], 'timed_segments': rows,
            'can_claim_audio_listened': False, 'can_claim_full_video_watched': False,
            'coverage': 'representative-windows' if sampling else 'full-audio-attempt'}
    if _source_cid(cid):
        result['cid'] = _source_cid(cid)
    if sampling:
        result['audioDurationSeconds'] = round(sampling['duration'], 3)
        result['sampleWindows'] = [{'startSeconds':start, 'endSeconds':round(start+length,3)}
                                   for start, length in sampling['windows']]
    return result



# Durable but short-lived local-only cache, for repeated *owner-authorized* BV
# reads. A successful cache hit does not relax the MCP read/permission gate.
_ASR_CACHE_VERSION=1
_ASR_CACHE_TTL=7*24*3600

def _asr_cache_file(bvid, model, lang):
    if not re.fullmatch(r'BV[0-9A-Za-z]{10}', bvid) or not re.fullmatch(r'[A-Za-z0-9-]{1,24}', model) or lang not in ('auto','zh','en'):
        return None
    home_value=os.environ.get('BILI_DUTY_HOME','').strip()
    if not home_value or os.environ.get('BILI_ASR_MODEL_PATH','').strip():return None # do not cache source-tree runs or mutable custom models
    home=Path(home_value)
    folder=Path(os.environ.get('DSH_MEDIA_CACHE_HOME') or home)/'asr-transcript-cache'
    if folder.is_symlink() or (folder.exists() and not folder.is_dir()):return None
    return folder/(f'{bvid}-{model}-{lang}-v{_ASR_CACHE_VERSION}.json')

def _read_asr_cache(bvid,model,lang):
    path=_asr_cache_file(bvid,model,lang)
    if path is None or path.is_symlink() or not path.is_file():return None
    try:
        if path.stat().st_size>64000:return None
        item=json.loads(path.read_text(encoding='utf8'))
        if (item.get('version')!=_ASR_CACHE_VERSION or item.get('bvid')!=bvid or
            item.get('model')!=model or item.get('lang')!=lang or
            not isinstance(item.get('createdAt'),(int,float)) or
            not 0<=time.time()-item['createdAt']<_ASR_CACHE_TTL):return None
        receipt=item.get('receipt')
        if (not isinstance(receipt,dict) or receipt.get('source')!='local-asr' or
            receipt.get('bvid')!=bvid or not isinstance(receipt.get('text'),str) or
            not receipt['text'].strip() or not isinstance(receipt.get('timed_segments'),list) or
            len(receipt['timed_segments'])>160):return None
        receipt=dict(receipt)
        cid=_source_cid(receipt.pop('cid', None))
        if cid:receipt['cid']=cid
        receipt['cacheHit']=True
        receipt['languageMode']=lang
        receipt['inferenceDevice']='cache'
        receipt['timings']={'schema':'life-asr-phase-timings/v1',
            'audioDownloadMs':0,'modelLoadMs':0,'clipExtractionMs':0,
            'inferenceMs':0,'receiptMs':0,'totalMs':0}
        return receipt
    except (OSError,ValueError,TypeError,KeyError):return None

def _write_asr_cache(bvid,model,lang,receipt):
    path=_asr_cache_file(bvid,model,lang)
    if path is None or not isinstance(receipt,dict) or not receipt.get('text'):return
    try:
        path.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
        if path.parent.is_symlink() or path.is_symlink():return
        safe={k:receipt[k] for k in ('bvid','source','asr_evidence','text','timed_segments','coverage') if k in receipt}
        cid=_source_cid(receipt.get('cid'))
        if cid:safe['cid']=cid
        for key in ('audioDurationSeconds','sampleWindows'):
            if key in receipt:safe[key]=receipt[key]
        if safe.get('source')!='local-asr' or len(safe.get('text',''))>12000:return
        payload=json.dumps({'version':_ASR_CACHE_VERSION,'bvid':bvid,'model':model,
                            'lang':lang,'createdAt':time.time(),'receipt':safe},ensure_ascii=False)
        if len(payload.encode('utf8'))>64000:return
        tmp=path.with_name(path.name+'.'+str(os.getpid())+'.tmp')
        try:
            with open(tmp,'x',encoding='utf8') as stream:stream.write(payload)
            os.chmod(tmp,0o600)
            os.replace(tmp,path)
        finally:
            if tmp.exists():tmp.unlink()
    except (OSError,ValueError,TypeError):pass # cache failure never blocks speech

def _load_whisper_auto(model_source, factory, *, ctranslate2_module=None):
    """Prefer actual CUDA inference where available; transparently retain CPU support.

    Never infer GPU availability from the presence of a display adapter alone.
    Missing/misconfigured CTranslate2, CUDA libraries or insufficient VRAM must
    not make the optional ASR capability unusable on an otherwise healthy host.
    """
    device_pref = os.environ.get('BILI_ASR_DEVICE', 'auto').strip().lower()
    if device_pref not in ('auto', 'cpu'):
        device_pref = 'auto'  # unknown operator setting cannot force unsafe modes
    if device_pref == 'auto':
        try:
            if ctranslate2_module is None:
                import ctranslate2 as ctranslate2_module
            if ctranslate2_module.get_cuda_device_count() > 0:
                for gpu_type in ('float16', 'int8'):
                    try:
                        model = factory(model_source, device='cuda', compute_type=gpu_type)
                        print('[asr] GPU CUDA 已加载，使用 %s 推理' % gpu_type, file=sys.stderr)
                        return model, 'cuda', gpu_type
                    except (RuntimeError, OSError, ValueError):
                        continue
                print('[asr] CUDA 模型加载不可用，自动使用 CPU int8', file=sys.stderr)
        except (ImportError, RuntimeError, OSError, ValueError, AttributeError):
            pass
    model = factory(model_source, device='cpu', compute_type='int8')
    print('[asr] 当前使用 CPU int8 推理', file=sys.stderr)
    return model, 'cpu', 'int8'


def _whisper_segments(model, source, lang):
    options = dict(language=None if lang == 'auto' else lang,
                   vad_filter=True, beam_size=1, condition_on_previous_text=False)
    try:
        return model.transcribe(source, **options)[0]
    except TypeError as exc:
        # faster-whisper 1.2.1 passes metadata_errors to av.open. PyAV 19
        # removed that keyword. Only this pre-inference API mismatch may
        # switch to local PCM input. Other model errors must propagate.
        if "unexpected keyword argument 'metadata_errors'" not in str(exc):
            raise
        import numpy as np
        audio = np.frombuffer(_pcm16(source), dtype='<i2').astype(np.float32)
        audio /= 32768.0
        return model.transcribe(audio, **options)[0]


def _run_whisper_segments(model, sources, lang, *, sampling=None):
    """Materialize lazy inference; never return partial GPU results as a success.

    If a CUDA runtime fails after loading, retry the bounded transcription once
    from the beginning on CPU rather than losing the user's video transcription.
    """
    from itertools import islice, chain
    def collect(loaded_model):
        if sampling:
            segments = chain.from_iterable(_offset_segments(
                _whisper_segments(loaded_model, filename, lang), offset)
                for filename, offset, _length in sampling['samples'])
        else:
            segments = _whisper_segments(loaded_model, sources, lang)
        return list(islice(segments, 2500))
    return collect(model)


def main(*, receipt_output=None) -> int:
    ap = argparse.ArgumentParser(description='把一条视频转成文字（默认自动检测语种）')
    ap.add_argument('target', help='BV 号 / B站链接 / 本地音视频文件')
    ap.add_argument('-o', '--out', help='写到这个文件（不给就打到标准输出）')
    ap.add_argument('--model', default=os.environ.get('BILI_DUTY_ASR_MODEL', 'small'),
                    help='Whisper 模型大小：tiny / base / small / medium（默认 small）')
    ap.add_argument('--lang', default=os.environ.get('BILI_ASR_LANGUAGE','auto'), choices=('auto','zh','en'), help='语种 auto（默认）/中文/英文')
    ap.add_argument('--json', action='store_true', help='输出带明确时间戳的 JSON 回执（只供受限 MCP 调用）')
    args = ap.parse_args()

    if args.json and not re.fullmatch(r'BV[0-9A-Za-z]{10}', args.target):
        print('[asr] JSON 模式仅允许精确 BV 号', file=sys.stderr)
        return 2
    # Explicit language setting + account-safe gate are enforced by the MCP
    # caller first. Cache only a validated public BV JSON result, never local files.
    if args.json and os.environ.get('BILI_ASR_CACHE','1')!='0':
        cached=_read_asr_cache(args.target,args.model,args.lang)
        if cached is not None:
            print(json.dumps(cached,ensure_ascii=False), file=receipt_output)
            return 0
    src = args.target
    # ⚠️ 不用 mkdtemp：沙箱只允许写"子进程启动前就存在"的目录，新建的会被拒 ✗
    #    这个目录由宿主（插件）预先建好；文件名固定，跑完自己清掉
    tmp = _TMP
    # ⭐ 每个视频用**自己的**文件名：以前写死 audio.m4a ⇒ 两轮同时跑会互相覆盖，
    #    上一轮转出来的其实是另一个视频的内容（2026-10-14 值班那轮亲踩 ✗）
    tag = os.path.basename(src).rsplit('.', 1)[0] or 'clip'
    tag = (re.sub(r'[^0-9A-Za-z_-]', '_', tag)[:32] or 'clip') + '-' + secrets.token_hex(4)
    clock = time.perf_counter
    started = clock()
    phase_ms = {'audioDownloadMs':0, 'modelLoadMs':0,
                'clipExtractionMs':0, 'inferenceMs':0, 'receiptMs':0}
    audio_provenance = {}
    try:
        phase_at = clock()
        if src.lower().startswith('http') or src.upper().startswith('BV'):
            print('[asr] 先下音频…', file=sys.stderr)
            src = fetch_audio(to_url(src), tmp, tag, observe=args.json,
                              provenance=audio_provenance if args.json else None)
        phase_ms['audioDownloadMs'] = round((clock()-phase_at)*1000)
        if not os.path.exists(src):
            print('[asr] 找不到文件：' + src, file=sys.stderr)
            return 2

        local_model = os.environ.get('BILI_ASR_MODEL_PATH', '').strip() if args.json else ''
        if local_model:
            model_dir = Path(local_model)
            if (not model_dir.is_absolute() or not model_dir.is_dir()
                or not (model_dir / 'model.bin').is_file()
                or not (model_dir / 'config.json').is_file()):
                print('[asr] 自定义模型目录缺少 model.bin / config.json', file=sys.stderr)
                return 2
            model_source = str(model_dir.resolve())
        else:
            # V2 model library is read-only to the Low-integrity Python worker.
            # HF_HOME remains the original sandbox-writable download cache.
            model_source = args.model
            homes = [os.environ.get('DSH_WHISPER_LIBRARY_HOME', ''), os.environ.get('HF_HOME', '')]
            core = os.environ.get('BILI_DUTY_HOME', '')
            if core:
                homes.append(str(Path(core) / '.hf-cache'))
            if re.fullmatch(r'(tiny|base|small|medium|large-v3)', args.model):
                for library in dict.fromkeys(h for h in homes if h):
                    snapshots = Path(library) / 'hub' / ('models--Systran--faster-whisper-' + args.model) / 'snapshots'
                    try:
                        candidates = sorted(snapshots.iterdir(), key=lambda p: p.name)[:32]
                        for snapshot in candidates:
                            if (snapshot / 'model.bin').is_file() and (snapshot / 'config.json').is_file():
                                model_source = str(snapshot)
                                break
                    except (OSError, PermissionError):
                        pass
                    if model_source != args.model:
                        break
        phase_at = clock()
        from faster_whisper import WhisperModel
        print('[asr] 加载模型 %s（第一次会自动下模型，之后就是本地读）…' % args.model, file=sys.stderr)
        model, inference_device, compute_type = _load_whisper_auto(model_source, WhisperModel)
        phase_ms['modelLoadMs'] = round((clock()-phase_at)*1000)
        phase_at = clock()
        sampling = _sample_audio_windows(src, tmp, tag)
        phase_ms['clipExtractionMs'] = round((clock()-phase_at)*1000)
        print('[asr] 开始转写…', file=sys.stderr)
        if sampling:
            print('[asr] 按操作者设置：仅转写 3 个代表性窗口（非整段转写）', file=sys.stderr)
        inference_at = clock()
        try:
            parts = _run_whisper_segments(model, src, args.lang, sampling=sampling)
        except (RuntimeError, OSError, ValueError):
            if inference_device != 'cuda':
                raise  # A genuine CPU failure is not a reason to loop or mask errors.
            print('[asr] CUDA 推理不可用，重新使用 CPU int8 完整转写', file=sys.stderr)
            del model
            model = WhisperModel(model_source, device='cpu', compute_type='int8')
            inference_device, compute_type = 'cpu', 'int8'
            parts = _run_whisper_segments(model, src, args.lang, sampling=sampling)
        phase_ms['inferenceMs'] = round((clock()-inference_at)*1000)
        phase_at = clock()
        receipt = _asr_receipt(args.target, parts, sampling=sampling, cid=audio_provenance.get('cid'))
        phase_ms['receiptMs'] = round((clock()-phase_at)*1000)
        receipt['timings'] = {'schema':'life-asr-phase-timings/v1',
                              **phase_ms,'totalMs':round((clock()-started)*1000)}
        receipt['languageMode']=args.lang
        receipt['inferenceDevice']=inference_device
        receipt['computeType']=compute_type
        if args.json and receipt.get('text') and os.environ.get('BILI_ASR_CACHE','1')!='0':
            _write_asr_cache(args.target,args.model,args.lang,receipt)
        text = receipt['text']
    finally:
        # 临时音频不留在磁盘上
        try:
            import glob
            for f in glob.glob(os.path.join(tmp, tag + '.*')):
                try:
                    os.remove(f)
                except Exception:
                    pass
        except Exception:
            pass

    if args.json:
        print(json.dumps(receipt, ensure_ascii=False), file=receipt_output)
        return 0
    if args.out:
        with open(args.out, 'w', encoding='utf-8') as f:
            f.write(text)
        print('[asr] 已写入：' + args.out, file=sys.stderr)
    else:
        print(text, file=receipt_output)
    return 0


if __name__ == '__main__':
    # Native dependencies can log directly to fd 1, corrupting the single
    # JSON document. Keep only explicit result writes on the parent pipe.
    with os.fdopen(os.dup(sys.stdout.fileno()), 'w', encoding='utf-8') as receipt:
        os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
        raise SystemExit(main(receipt_output=receipt))
