"""Historical bounded CLI input plus the current native vision worker boundary."""
import json
import importlib.util
import tempfile
import pathlib
import subprocess
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parent.parent
RETIRED = ROOT/'test'/'fixtures'/'retired-headless'/'vision_dsh.py'
sys.path.insert(0,str(ROOT/'lib'))
spec=importlib.util.spec_from_file_location('current_vision_worker', ROOT/'lib'/'vision_dsh.py')
current=importlib.util.module_from_spec(spec)
spec.loader.exec_module(current)

class VisionWorkerSafety(unittest.TestCase):
    def launch(self, payload):
        p=subprocess.run([sys.executable,str(RETIRED),'--describe-stdin','--home',str(ROOT)],
                         input=payload,encoding='utf8',capture_output=True,timeout=10)
        self.assertEqual(p.returncode,0)
        return json.loads(p.stdout)

    def test_bad_video_id_denied_before_fetch(self):
        r=self.launch(json.dumps({'bvid':'not-a-BV'}))
        self.assertEqual(r['status'],'invalid_vision_worker_request')

    def test_bad_json_denied(self):
        r=self.launch('{malformed')
        self.assertEqual(r['status'],'invalid_vision_worker_request')

    def test_oversize_denied(self):
        r=self.launch('x'*5000)
        self.assertEqual(r['status'],'invalid_vision_worker_request')

    def test_unsupported_mode_denied(self):
        p=subprocess.run([sys.executable,str(RETIRED),'--home',str(ROOT)],
                         encoding='utf8',capture_output=True,timeout=10)
        self.assertEqual(json.loads(p.stdout)['status'],'unsupported_vision_worker_mode')

    def test_production_mcp_requires_selected_worker(self):
        text=(ROOT/'vendor'/'bilibili-mcp'/'mcp_server.py').read_text(encoding='utf8')
        # Production no longer dispatches a CLI; the Python callback is the
        # exact scoped, single-tool host route exercised by the Node bridge tests.
        self.assertIn("os.environ.get('BILI_HOST_VISION_PORT')",text)
        self.assertIn("os.environ.get('BILI_MCP_TOOLS') != 'bili_preview_vision'",text)
        self.assertIn("os.environ.get('BILI_JS_MCP_ADAPTER') != '0'",text)
        self.assertIn('asyncio.to_thread(describe_with_host,bvid,_DUTY_HOME,',text)
        self.assertIn('infer=infer_via_host',text)
        self.assertFalse(hasattr(current,'describe_with_dsh'))
        with tempfile.TemporaryDirectory() as home:
            def forbidden(*_):self.fail('invalid native request must not sample or infer')
            for bvid,source,depth,status in [
                ('not-a-BV','preview','standard','invalid_bvid'),
                ('BV1234567890','invalid','standard','invalid_source'),
                ('BV1234567890','preview','invalid','invalid_depth'),
                ('BV1234567890','preview','skim','skipped_by_fish'),
                ('BV1234567890','preview','standard','vision_model_unavailable'),
            ]:
                with self.subTest(status=status):
                    r=current.describe_with_host(bvid,home,sample=forbidden,infer=forbidden,
                        perception_source=source,view_depth=depth,env={})
                    self.assertFalse(r['ok']);self.assertEqual(r['status'],status)

if __name__=='__main__': unittest.main()
