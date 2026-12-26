"""Current host-owned visual inference: exact in-memory loopback payload, no CLI."""
import base64
import importlib.util
import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

SOURCE = Path(__file__).parents[1] / 'lib' / 'vision_dsh.py'
spec = importlib.util.spec_from_file_location('vision_host_owned', SOURCE)
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        self.server.requests += 1
        packet = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.headers.get('Authorization') != 'Bearer ' + 'a' * 64 or self.path != '/vision':
            self.send_response(403)
            self.end_headers()
            return
        self.server.packets.append(packet)
        body = json.dumps(self.server.result).encode('utf8')
        self.send_response(self.server.status)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class TestHostOwnedVision(unittest.TestCase):
    def setUp(self):
        self.httpd = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.httpd.packets = []
        self.httpd.requests = 0
        self.httpd.status = 200
        self.httpd.result = {'ok': True, 'answer': 'VISION_DESC: observed'}
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.env = {'BILI_HOST_VISION_TOKEN': 'a' * 64, 'BILI_HOST_VISION_PORT': str(self.httpd.server_port)}

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)

    def infer(self, env=None):
        with patch.dict(os.environ, self.env if env is None else env, clear=True):
            return v.infer_via_host('fixture observation', [{'bytes': b'\xff\xd8fixture'}])

    def test_native_host_receives_exact_prompt_and_image_without_cli_arguments(self):
        self.assertEqual(self.infer(), 'VISION_DESC: observed')
        self.assertEqual(self.httpd.packets, [{'prompt': 'fixture observation', 'images': [
            {'mimeType': 'image/jpeg', 'data': base64.b64encode(b'\xff\xd8fixture').decode('ascii')}]}])
        self.assertFalse(hasattr(v, '_run_host_owned_vision_cli'))

    def test_host_failure_only_transports_known_categories(self):
        self.httpd.status = 503
        self.httpd.result = {'ok': False, 'protocol': 'attachment-ref', 'code': 'vision-dsh-attachment', 'message': 'private'}
        with self.assertRaises(v.HostVisionFailure) as failure:
            self.infer()
        self.assertEqual(failure.exception.code, 'vision-dsh-attachment')
        self.assertEqual(failure.exception.protocol, 'attachment-ref')
        self.assertNotIn('private', str(failure.exception))
        self.httpd.result['code'] = 'private'
        with self.assertRaises(HTTPError):
            self.infer()

    def test_missing_bearer_rejected_without_connection(self):
        for token in ('', 'not-a-capability'):
            with self.assertRaisesRegex(ValueError, 'host vision unavailable'):
                self.infer({**self.env, 'BILI_HOST_VISION_TOKEN': token})
        self.assertEqual(self.httpd.requests, 0)

    def test_host_rejection_is_not_visual_success_and_does_not_echo_body(self):
        self.httpd.status = 403
        self.httpd.result = {'ok': False, 'error': 'PRIVATE_PROVIDER_RESPONSE'}
        with self.assertRaises(HTTPError) as rejected:
            self.infer()
        self.assertNotIn('PRIVATE_PROVIDER_RESPONSE', str(rejected.exception))
        self.httpd.status = 200
        with self.assertRaisesRegex(ValueError, '^host model unavailable$'):
            self.infer()


if __name__ == '__main__':
    unittest.main()
