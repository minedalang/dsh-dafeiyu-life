import importlib.util
import json
import sys
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'lib'))
spec=importlib.util.spec_from_file_location('preview_v2457', ROOT/'lib'/'preview_vision.py')
pv=importlib.util.module_from_spec(spec)
spec.loader.exec_module(pv)
spec_dsh=importlib.util.spec_from_file_location('vision_dsh_v2457', ROOT/'lib'/'vision_dsh.py')
vision_dsh=importlib.util.module_from_spec(spec_dsh)
spec_dsh.loader.exec_module(vision_dsh)

class VisionDailyLimitV2457(unittest.TestCase):
    def test_legacy_limit_env_zero_does_not_block_or_reset_existing_usage(self):
        with TemporaryDirectory() as temp:
            home=Path(temp)
            with patch.dict('os.environ',{'BILI_VISION_DAILY_LIMIT':'0'}):
                for _ in range(205):
                    pv._record_vision_attempt(home)
            import sqlite3
            from datetime import datetime
            with closing(sqlite3.connect(home/'vision-usage.sqlite3')) as db:
                self.assertEqual(db.execute('SELECT used FROM usage WHERE day=?',
                    (datetime.now().strftime('%Y-%m-%d'),)).fetchone()[0],205)

    def test_dsh_records_attempt_but_ignores_old_env_limit(self):
        with TemporaryDirectory() as temp:
            home=Path(temp)
            env={'BILI_VISION_DSH_PROVIDER':'mock','BILI_VISION_DSH_MODEL':'vision',
                 'BILI_HOST_VISION_ROUTE_KEY':'fixture','BILI_VISION_DAILY_LIMIT':'0'}
            called=[]
            def sample():
                return {'ok':True,'bvid':'BV1234567890','times':[4,8],'focus_window':None,
                        'sampling':{'storyboard_count':1,'frames_selected':2},'frames':[
                        {'bytes':b'jpeg','second':4,'tile_times':[4,8],'grid_cols':2,'grid_rows':1,'tile_count':2}]}
            def infer(prompt,images):
                called.append(images)
                return 'VISION_DESC:\n分镜图1：\nR1C1：可见一只黄色鸟。\nR1C2：蓝色背景。'
            with patch.dict('os.environ',{'BILI_VISION_DAILY_LIMIT':'0'}):
                result=vision_dsh.describe_with_host('BV1234567890',home,env=env,
                    sample=sample,infer=infer,perception_source='preview',view_depth='standard')
            self.assertEqual(result['status'],'analyzed',result)
            self.assertEqual(len(called),1)
            import sqlite3
            from datetime import datetime
            with closing(sqlite3.connect(home/'vision-usage.sqlite3')) as db:
                self.assertEqual(db.execute('SELECT used FROM usage WHERE day=?',
                    (datetime.now().strftime('%Y-%m-%d'),)).fetchone()[0],1)

if __name__=='__main__': unittest.main()
