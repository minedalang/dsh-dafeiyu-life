"""Local media only. No account, network or model download."""
import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import wave
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'lib'))
import adaptive_video as video
import asr


class HostMedia(unittest.TestCase):
    def test_desktop_or_bad_explicit_selection_does_not_switch_decoder(self):
        with patch.dict(os.environ, {'BILI_DSHM_INTERNAL_STDIO': '0'}):
            self.assertFalse(video._host_pyav())
        with patch.dict(os.environ, {'BILI_DSHM_INTERNAL_STDIO': '1', 'BILI_FFMPEG_PATH': 'invalid'}):
            self.assertFalse(video._host_pyav())

    @unittest.skipUnless(importlib.util.find_spec('av'), 'needs PyAV')
    def test_shipped_decoder_fixture_works_without_cli_or_encoder(self):
        with patch.dict(os.environ, {'BILI_DSHM_INTERNAL_STDIO': '1', 'BILI_FFMPEG_PATH': '', 'PATH': ''}):
            self.assertEqual(video._decoder_selftest(),
                {'ok': True, 'backend': 'pyav', 'indexed': True, 'decoded': True, 'focused': True})
            with patch.object(video, '_DECODER_FIXTURE', 'eA=='):
                self.assertFalse(video._decoder_selftest()['ok'])
            with patch.dict(os.environ, {'BILI_FFMPEG_PATH': '/invalid/ffmpeg'}):
                self.assertFalse(video._decoder_selftest()['ok'])

    def test_model_error_must_not_replay_inference(self):
        class Broken:
            calls = 0

            def transcribe(self, src, **options):
                self.calls += 1
                raise TypeError("unexpected keyword argument 'different'")

        model = Broken()
        with self.assertRaises(TypeError):
            asr._whisper_segments(model, 'file', 'auto')
        self.assertEqual(model.calls, 1)

    @unittest.skipUnless(importlib.util.find_spec('av') and shutil.which('ffmpeg'), 'needs PyAV and fixture encoder')
    def test_focus_pixels_and_local_only_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'two.mp4'
            subprocess.run(['ffmpeg', '-nostdin', '-v', 'error', '-f', 'lavfi', '-i',
                            'color=red:s=160x90:r=10:d=2', '-f', 'lavfi', '-i', 'color=blue:s=160x90:r=10:d=2',
                            '-filter_complex', 'concat=n=2:v=1:a=0', '-g', '10', '-c:v', 'mpeg4', str(path)],
                           check=True, timeout=20)
            with patch.dict(os.environ, {'BILI_DSHM_INTERNAL_STDIO': '1', 'BILI_FFMPEG_PATH': '', 'PATH': ''}):
                self.assertTrue(video._packet_index(path))
                for start, channel in [(0.5, 0), (2.5, 2)]:
                    frames = video._decode_samples(path, start=start, length=1, focused=True)
                    self.assertEqual(len(frames), 2)
                    for frame in frames:
                        self.assertEqual(frame.size, (640, 360))
                        self.assertGreater(frame.getpixel((320, 180))[channel], 230)
                        self.assertEqual(frame.getpixel((220, 180)), (0, 0, 0))
                with self.assertRaises(video.AdaptiveUnavailable):
                    video._decode_samples(path, start=22, length=1)
                path.write_bytes(b'#EXTM3U\nnot-media\n')
                with self.assertRaises(video.AdaptiveUnavailable):
                    video._decode_samples(path, start=0, length=1)

    @unittest.skipUnless(importlib.util.find_spec('av') and importlib.util.find_spec('numpy'), 'needs ASR audio libraries')
    def test_real_pcm_and_representative_window_offsets(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'audio.wav'
            with wave.open(str(path), 'wb') as out:
                out.setparams((1, 2, 16000, 0, 'NONE', ''))
                for i in range(500):
                    out.writeframesraw(i.to_bytes(2, 'little') * 16000)
            with patch.dict(os.environ, {'BILI_DSHM_INTERNAL_STDIO': '1', 'BILI_ASR_LONG_VIDEO_MODE': 'sample', 'PATH': ''}):
                result = asr._sample_audio_windows(str(path), tmp, 'test')
            self.assertEqual(result['windows'], [(0, 60), (220, 60), (440, 60)])
            for file, start, length in result['samples']:
                with wave.open(file) as excerpt:
                    self.assertEqual(excerpt.getnframes(), length * 16000)
                    self.assertEqual(int.from_bytes(excerpt.readframes(1), 'little'), start)

            class LocalModel:
                def transcribe(self, src, **options):
                    if isinstance(src, str):
                        raise TypeError("open() got an unexpected keyword argument 'metadata_errors'")
                    return (src, None)

            decoded = asr._whisper_segments(LocalModel(), file, 'zh')
            self.assertEqual(decoded.shape, (960000,))
            self.assertAlmostEqual(decoded[0], 440 / 32768)
