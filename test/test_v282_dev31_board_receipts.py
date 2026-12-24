"""Regression: two observed JPEG boards cannot collapse into one incomplete local model receipt."""
import json
import errno
import sys
import random
import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'lib'))
import preview_vision as pv
from test_v281_dev3b16_preview_storyboard import fake_api, image_fetch, BV

class PerBoardVision(unittest.TestCase):
    @staticmethod
    def render_board(board):
        cols=board.get('grid_cols',4)
        return '\n'.join(f'R{i//cols+1}C{i%cols+1} [{pv._board_clock(t)}]：通道；动作不确定；文字看不清。'
                         for i,t in enumerate(board['tile_times']))

    def run_preview(self, infer):
        with TemporaryDirectory() as home, \
             patch.object(pv, '_json_api', side_effect=fake_api), \
             patch.object(pv, '_safe_api_get', side_effect=image_fetch), \
             patch.object(pv, '_call_local_ollama', side_effect=infer) as worker:
            output = pv.analyze_preview(BV, home, storyboard=True, max_frames=24,
                                        enabled=True, model='openbmb/minicpm-v4.7:1b',debug=True)
            return output, worker.call_args_list


    def test_raw_answer_sidecar_is_available_for_host_level_proof_failures(self):
        source = Path(pv.__file__).read_text(encoding='utf-8')
        for function_name in ('_analyze_preview_core', '_analyze_perception_impl'):
            start = source.index('def ' + function_name + '(')
            next_def = source.find('\ndef ', start + 5)
            function_source = source[start:next_def if next_def > 0 else len(source)]
            save = function_source.index('_save_failed_storyboard_raw(')
            completeness = function_source.index("if len(receipts)!=len(frames) or any(r['status']!='analyzed' for r in receipts):")
            self.assertLess(save, completeness)
        self.assertIn("diagnostic_attempts=[] if answer.get('debugCapture') and retain_diagnostic_raw else None", source)
        self.assertIn("diagnostic_attempts=[] if debug and capture and retain_diagnostic_raw else None", source)
        dsh = (ROOT / 'lib' / 'vision_dsh.py').read_text(encoding='utf-8')
        save = dsh.index("_save_failed_storyboard_raw(home,observed['debugCapture']")
        completeness = dsh.index('if not complete:', save)
        self.assertLess(save, completeness)
        self.assertIn("if retain_diagnostic_raw and debug_capture and observed.get('debugCapture'):", dsh)
        mcp = (ROOT / 'vendor' / 'bilibili-mcp' / 'mcp_server.py').read_text(encoding='utf-8')
        self.assertEqual(mcp.count('retain_diagnostic_raw=capture_for_gallery is True and retain_gallery_diagnostic_raw is True'), 2)
        self.assertIn('retain_gallery_diagnostic_raw: bool = True', mcp)

        capture = {'id': 'b' * 32, 'bvid': 'BV1234567890', 'kind': 'storyboard', 'createdAt': 123}
        raw = 'R1C1：模型返回的完整原始描述。'
        attempts = [{'path': 'paired', 'boardIndices': [1], 'text': raw, 'truncated': False}]
        with TemporaryDirectory() as home:
            root = Path(home) / 'vision-perception-captures' / capture['id']
            root.mkdir(parents=True)
            (root / 'receipt.json').write_text(json.dumps(capture), encoding='utf-8')
            pv._save_failed_storyboard_raw(home, capture, attempts)
            saved = json.loads((root / 'failed-storyboard.vision').read_text(encoding='utf-8'))
            self.assertEqual(saved['attempts'][0]['text'], raw)

    def test_model_length_metadata_distinct_from_raw_copy_limit(self):
        board={'rank':0,'second':10,'tile_count':12,'bytes':b'fixture','tile_times':list(range(10,22)),'grid_cols':4,'grid_rows':3}
        answer='\n'.join(f'R{i//4+1}C{i%4+1}：画面观察。' for i in range(12))+'\n视觉记忆摘要：'+'部分画面相似，'*300
        attempts=[]
        def infer(frames,model):
            return pv._call_local_ollama(frames,model,_lab_transport=lambda payload,timeout:json.dumps({'message':{'content':answer},'done_reason':'length','done':True,'eval_count':payload['options']['num_predict']}).encode())
        text,receipts=pv._analyze_local_storyboards([board],'qwen3.5:4b',_lab_infer=infer,_diagnostic_attempts=attempts)
        self.assertEqual(receipts[0]['status'],'incomplete')
        self.assertEqual(receipts[0]['errorCode'],'vision_board_truncated')
        self.assertEqual(attempts[0]['text'],answer)
        self.assertFalse(attempts[0]['truncated'])
        self.assertEqual(attempts[0]['modelReceipt']['doneReason'],'length')
        self.assertEqual(attempts[0]['modelReceipt']['outputTokens'],attempts[0]['modelReceipt']['predictBudget'])

    def test_host_binds_exact_cells_to_fractional_sample_clocks(self):
        boards=[{'rank':j,'second':6010.4+j*13,'tile_count':12,'bytes':bytes([65+j]),
                 'tile_times':[6010.4+j*13+i for i in range(12)],'grid_cols':4,'grid_rows':3} for j in range(2)]
        def cells(b):
            return '\n'.join(f'- **R{i//4+1}C{i%4+1}**：不同格子的可见画面。' for i in range(12))+'\n视觉记忆摘要：只归纳可见场景。'
        class Reply:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def __init__(self,group):self.group=group
            def read(self,n):return json.dumps({'message':{'content':'\n'.join(f'## 分镜图 {b["rank"]+1}：\n'+cells(b) for b in self.group)},'done':True,'done_reason':'stop'}).encode()
        class Opener:
            def open(self,req,timeout=None):
                data=json.loads(req.data)
                assert '采样时刻由程序绑定' in data['messages'][0]['content']
                assert 'R1C1=[' not in data['messages'][0]['content']
                assert len(data['messages'][0]['images'])==2
                import base64
                group=[next(b for b in boards if b['bytes']==base64.b64decode(jpg)) for jpg in data['messages'][0]['images']]
                return Reply(group)
        with patch('urllib.request.build_opener',return_value=Opener()):
            text,receipts=pv._analyze_local_storyboards(boards,'qwen3.5:4b')
        self.assertEqual([r['status'] for r in receipts],['analyzed','analyzed'])
        self.assertEqual([r['modelAttempts'] for r in receipts],[1,1])
        for b,r in zip(boards,receipts):
            self.assertEqual(r['times'],b['tile_times'])
            self.assertTrue(pv._local_board_cell_times_valid(r['description'],b))
        self.assertIn('R1C1 [100:10]',text)
        self.assertIn('R1C1 [100:23]',text)

    def test_cell_only_reply_cannot_relabel_bad_or_missing_observations(self):
        b={'second':10,'tile_times':[10.4,14.8],'grid_cols':2,'grid_rows':1,'tile_count':2,'bytes':b'jpeg'}
        good='R1C1：看到一只鸟。\nR1C2：看到羽毛。'
        self.assertTrue(pv._local_board_cell_times_valid(pv._bind_local_board_clocks(good,b),b))
        invalid=[good.splitlines()[0],good.replace('R1C2','R1C1'),good.replace('R1C2','R2C1'),
                 good.replace('看到一只鸟。','[00:14]：看到一只鸟。'),
                 good.replace('R1C1：','R1C1 [00:14]：').replace('R1C2：','R1C2 [00:10]：'),
                 good.replace('R1C1：','R1C1 [00:11]：'),good+'\n视觉记忆摘要：R3C3 可见。']
        for raw in invalid:
            with self.subTest(raw=raw),patch.object(pv,'_call_local_ollama',return_value=raw) as work:
                text,receipts=pv._analyze_local_storyboards([b],'qwen3.5:2b')
                self.assertEqual(text,'')
                self.assertEqual(receipts[0]['status'],'incomplete')
                self.assertEqual(work.call_count,1)
                self.assertNotIn('description',receipts[0])

    def test_explicit_cell_label_formats_do_not_discard_real_observations(self):
        boards=[{'rank':i,'second':i*20+10,'tile_times':list(range(i*20+10,i*20+22)),
                 'grid_cols':4,'grid_rows':3,'tile_count':12,'bytes':b'jpeg'} for i in range(2)]
        def render(b):
            if b['rank']==0:
                return ' '.join(f'格号：R{i//4+1}C{i%4+1} 场景：雪地开阔地。 动作：人物站立。' for i in range(12))
            return '\n'.join(f'格号：R{i//4+1}C{i%4+1}：蓝发少女在窗边，字幕显示“现在求饶已经晚了”。' for i in range(12))
        with patch.object(pv,'_call_local_ollama',side_effect=lambda group,*a,**kw:render(group[0])) as model:
            _,receipts=pv._analyze_local_storyboards(boards,'qwen3.5:2b')
        self.assertEqual(model.call_count,2)
        self.assertEqual([r['status'] for r in receipts],['analyzed','analyzed'])
        for b,r in zip(boards,receipts):
            self.assertEqual(r['parseDiagnostics']['parsedCells'],12)
            self.assertTrue(pv._local_board_cell_times_valid(r['description'],b))
            self.assertIn('R3C4',r['description'])

    def test_labeled_cells_do_not_invent_missing_or_misaligned_evidence(self):
        b={'rank':0,'second':10,'tile_times':[10,14],'grid_cols':2,'grid_rows':1}
        good='格号：R1C1：树叶。 格号：R1C2：羽毛。'
        self.assertIsNone(pv._parse_board_receipt(good,b)[2])
        for bad in (good.replace('R1C2','R1C1'),good.replace('R1C2','R9C9'),
                    good.replace('R1C2：','R1C2 [00:10]：'),good.replace('羽毛。','未识别。'),
                    '格号：R1C1：屏幕写着“示例 格号：R1C2：羽毛。”',
                    '格号：R1C1：树叶。 格号：R1C2：'):
            with self.subTest(raw=bad):
                parsed,_,error=pv._parse_board_receipt(bad,b)
                self.assertIsNotNone(error)
                self.assertNotEqual(parsed.get('status'),'analyzed')
        parsed,_,error=pv._parse_board_receipt('格号：R1C2：羽毛。',b)
        self.assertIsNotNone(error)
        self.assertEqual(parsed['partialCells'],[{'cellIndex':2,'time':14,'description':'R1C2 [00:14]：羽毛。'}])

    def test_fenced_reordered_cells_and_ascii_summary_bind_without_retry(self):
        b={'second':10,'tile_times':[10.4,14.8],'grid_cols':2,'grid_rows':1,'tile_count':2,'bytes':b'jpeg'}
        raw='```markdown\nR1C2：看到羽毛。\nR1C1：看到一只鸟。\n视觉记忆摘要: 画面中有鸟。\n```'
        with patch.object(pv,'_call_local_ollama',return_value=raw) as work:
            text,receipts=pv._analyze_local_storyboards([b],'qwen3.5:2b')
        self.assertEqual(work.call_count,1)
        self.assertEqual(receipts[0]['status'],'analyzed')
        self.assertIn('R1C1 [00:10]：看到一只鸟。\nR1C2 [00:14]：看到羽毛。',text)
        self.assertIn('视觉记忆摘要：画面中有鸟。',text)

    def test_partial_cells_retained_without_complete_receipt_or_guessing(self):
        b={'second':10,'tile_times':[10.4,14.8],'grid_cols':2,'grid_rows':1,'tile_count':2,'bytes':b'jpeg'}
        class Reply:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def read(self,n):return json.dumps({'message':{'content':'R1C2：看到羽毛。'},'done':True,'done_reason':'stop'}).encode()
        class Opener:
            def open(self,req,timeout=None):return Reply()
        with patch('urllib.request.build_opener',return_value=Opener()) as work:
            text,receipts=pv._analyze_local_storyboards([b],'qwen3.5:2b')
        self.assertEqual(work.call_count,1)
        self.assertEqual(text,'')
        self.assertEqual(receipts[0]['status'],'incomplete')
        self.assertNotIn('description',receipts[0])
        self.assertEqual(receipts[0]['partialCells'],[{'cellIndex':2,'time':14.8,'description':'R1C2 [00:14]：看到羽毛。'}])
        for raw in ('R1C2 [00:10]：鸟。','R1C2：鸟。\nR1C2：树。','R2C1：鸟。','R1C1：鸟。\nR1C2 [00:14]：羽毛。','R1C2：未完成'):
            self.assertEqual(pv._partial_board_cells(raw,b),[],raw)

    def test_fenced_batch_keeps_explicit_board_identity(self):
        boards=[{'rank':0},{'rank':1}]
        raw='```text\n**分镜图1：**\nR1C1：鸟。\n**分镜图2：**\nR1C1：树。\n```'
        self.assertEqual(pv._split_storyboard_batch(raw,boards),['R1C1：鸟。','R1C1：树。'])
        with self.assertRaises(ValueError):
            pv._split_storyboard_batch(raw.replace('分镜图2','分镜图1'),boards)

    def test_single_cell_only_reply_uses_real_ollama_parser_without_extra_call(self):
        b={'second':10,'tile_times':[10.4,14.8],'grid_cols':2,'grid_rows':1,'tile_count':2,'bytes':b'jpeg'}
        class Reply:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def read(self,n):return json.dumps({'message':{'content':'R1C1：看到树叶。\nR1C2：看到羽毛。'},'done':True,'done_reason':'stop'}).encode()
        class Opener:
            def open(self,req,timeout=None):return Reply()
        with patch('urllib.request.build_opener',return_value=Opener()) as model:
            _,receipts=pv._analyze_local_storyboards([b],'qwen3.5:2b')
        self.assertEqual(model.call_count,1)
        self.assertEqual(receipts[0]['status'],'analyzed')
        self.assertIn('[00:14]',receipts[0]['description'])

    def test_summary_citing_a_real_cell_does_not_invalidate_complete_grid(self):
        board={'second':10,'tile_times':list(range(10,22)),'grid_cols':4,'grid_rows':3}
        answer=self.render_board(board)+'\n视觉记忆摘要：R1C1 与 R3C4 显示相似场景。'
        self.assertTrue(pv._local_board_grid_valid(answer,board))
        self.assertTrue(pv._local_board_cell_times_valid(answer,board))
        self.assertFalse(pv._local_board_grid_valid(
            answer+'\n视觉记忆摘要：不存在的 R4C1 画面。',board))

    def test_markdown_cell_format_and_summary_still_need_true_clock_anchors(self):
        board={'second':10,'tile_times':list(range(10,22)),'grid_cols':4,'grid_rows':3}
        rows=[f'- **R{i//4+1}C{i%4+1} [{pv._board_clock(t)}]**：清晰可见的独立画面。'
              for i,t in enumerate(board['tile_times'])]
        answer='\n'.join(rows)+'\n视觉记忆摘要：场景多次变化。'
        self.assertTrue(pv._local_board_grid_valid(answer,board))
        self.assertTrue(pv._local_board_cell_times_valid(answer,board))
        self.assertFalse(pv._local_board_cell_times_valid(answer.replace('[00:10]','[00:11]',1),board))
        self.assertFalse(pv._local_board_grid_valid(answer.replace('R2C1','R1C1',1),board))
        self.assertFalse(pv._local_board_grid_valid(answer.replace('：清晰可见的独立画面。','：',1),board))

    def test_preview_board_prints_real_grid_identifiers_including_partial_row(self):
        from PIL import ImageDraw
        items=[{'second':float(i),'tile':Image.new('RGB',(160,90),'gray')} for i in range(5)]
        texts=[]
        original=ImageDraw.ImageDraw.text
        def capture(draw,xy,text,*args,**kwargs):
            texts.append(text)
            return original(draw,xy,text,*args,**kwargs)
        with patch.object(ImageDraw.ImageDraw,'text',capture):
            board=pv._make_preview_boards(items)[0]
        self.assertEqual(texts,['R1C1 00:00','R1C2 00:01','R1C3 00:02','R1C4 00:03','R2C1 00:04']+['NO FRAME']*3)
        self.assertEqual(board['tile_count'],5)
        self.assertEqual(board['grid_rows'],2)

    def test_real_missing_cells_remain_incomplete_without_new_calls(self):
        items=[{'second':float(i),'tile':Image.new('RGB',(32,18),'gray')}
               for i in range(12)]
        board=pv._make_preview_boards(items)[0]
        with patch.object(pv,'_call_local_ollama',return_value='R1C1 [00:00]：只描述一格。') as worker:
            description,receipts=pv._analyze_local_storyboards([board],'qwen3.5:2b')
        self.assertEqual(worker.call_count,1,'missing tiles must not trigger extra Ollama requests')
        self.assertEqual(description,'')
        self.assertEqual(receipts[0]['modelAttempts'],1)
        self.assertEqual(receipts[0]['status'],'incomplete')
        self.assertEqual(receipts[0]['errorCode'],'vision_board_grid_mismatch')
        self.assertNotIn('description',receipts[0])

    def test_owner_debug_returns_verified_board_without_durable_cache_commit(self):
        """A post-Ollama cache failure used to erase a valid Debug receipt."""
        with TemporaryDirectory() as home, \
             patch.object(pv, '_json_api', side_effect=fake_api), \
             patch.object(pv, '_safe_api_get', side_effect=image_fetch), \
             patch.dict(os.environ, {'DSH_OWNER_VIDEO_DEBUG_STAGE':'1', 'DSH_OWNER_DEBUG_VISION_BUDGET_SEC':'300'}), \
             patch.object(pv, '_save_vision_cache', side_effect=PermissionError('simulated migrated cache denied')) as save:
            def infer(frames, _model):
                self.assertEqual(len(frames), 1)
                return self.render_board(frames[0])
            with patch.object(pv, '_call_local_ollama', side_effect=infer) as model:
                output = pv.analyze_preview(BV, home, storyboard=True, max_frames=12,
                    enabled=True, model='qwen3.5:2b', debug=True)
            self.assertEqual(model.call_count, 1)
            self.assertEqual(output['status'], 'analyzed')
            self.assertTrue(output['description'])
            self.assertEqual(output['visionBoardReceipts'][0]['status'], 'analyzed')
            save.assert_not_called()
            self.assertFalse((Path(home)/'vision-cache').exists(),
                'owner Debug must not commit a production vision cache')

    def test_owner_adaptive_debug_does_not_commit_migrated_cache(self):
        result={'ok':True,'status':'frames_ready','bvid':BV,'times':[3.0],
            'frames':[{'second':3.0,'bytes':b'fake-jpeg'}],
            'sampling':{'strategy':'synthetic'},
            'image_source':'B站公开视频片段（离线解码）'}
        with TemporaryDirectory() as home, \
             patch.dict(os.environ, {'DSH_OWNER_VIDEO_DEBUG_STAGE':'1',
                                     'DSH_OWNER_DEBUG_VISION_BUDGET_SEC':'300'}), \
             patch('adaptive_video.acquire_adaptive_frames',return_value=result), \
             patch.object(pv,'_capture_actual_video_images',return_value=None), \
             patch.object(pv,'_call_local_ollama',return_value='在采样画面中可见颜色变化。') as infer, \
             patch.object(pv,'_save_vision_cache',side_effect=PermissionError('D: cache denied')) as save:
            output=pv.analyze_perception(BV,home,perception_source='adaptive',debug=True,
                enabled=True,model='qwen3.5:2b',max_frames=12)
            self.assertEqual(output['status'],'analyzed')
            self.assertTrue(output['description'])
            self.assertEqual(infer.call_count,1)
            save.assert_not_called()

    def test_existing_read_only_cache_file_retries_one_atomic_replace(self):
        with TemporaryDirectory() as folder:
            cache=Path(folder)/'vision-cache'/'BV-readonly.json'
            cache.parent.mkdir()
            cache.write_text('{"prior":true}',encoding='utf8')
            cache.chmod(0o400)
            actual_replace=pv.os.replace
            attempts=[]
            def deny_first_then_replace(src,dst):
                attempts.append((src,dst))
                if len(attempts)==1:
                    raise PermissionError(errno.EACCES,'simulated legacy read-only flag')
                return actual_replace(src,dst)
            with patch.object(pv.os,'replace',side_effect=deny_first_then_replace):
                self.assertIsNone(pv._save_vision_cache(cache,{'updated':True}))
            self.assertEqual(len(attempts),2)
            self.assertEqual(json.loads(cache.read_text(encoding='utf8')),{'updated':True})
            self.assertEqual(list(cache.parent.glob('.*.tmp')),[])

    def test_permission_denial_on_writable_cache_never_changes_its_acl(self):
        with TemporaryDirectory() as folder:
            cache=Path(folder)/'vision-cache'/'BV-denied.json'
            cache.parent.mkdir()
            cache.write_text('{"prior":true}',encoding='utf8')
            with patch.object(pv.os,'replace',side_effect=PermissionError(errno.EACCES,'ACL denied')) as replace:
                with patch.object(Path,'chmod',side_effect=AssertionError('must not chmod writable cache')):
                    self.assertEqual(pv._save_vision_cache(cache,{'updated':True}),'vision_cache_permission_denied')
            replace.assert_called_once()
            self.assertEqual(cache.read_text(encoding='utf8'),'{"prior":true}')

    def test_normal_read_still_commits_model_cache(self):
        with TemporaryDirectory() as home, \
             patch.object(pv, '_json_api', side_effect=fake_api), \
             patch.object(pv, '_safe_api_get', side_effect=image_fetch), \
             patch.object(pv, '_save_vision_cache', return_value='vision_cache_permission_denied') as save:
            with patch.object(pv, '_call_local_ollama', side_effect=lambda frames,_model:self.render_board(frames[0])):
                output = pv.analyze_preview(BV,home,storyboard=True,max_frames=12,
                    enabled=True, model='qwen3.5:2b',debug=False)
            self.assertEqual(output['status'],'analyzed')
            self.assertEqual(output['cacheErrorCode'],'vision_cache_permission_denied')
            save.assert_called_once()

    def test_non_image_board_does_not_trigger_new_calls(self):
        board={'rank':0,'second':0,'bytes':b'not-jpeg','tile_count':12,
               'tile_times':list(range(12)),'grid_cols':4,'grid_rows':3}
        with patch.object(pv,'_call_local_ollama',return_value='R1C1 [00:00]：不完整。') as infer:
            description,receipts=pv._analyze_local_storyboards([board],'qwen3.5:2b')
        self.assertEqual(infer.call_count,1)
        self.assertEqual(description,'')
        self.assertEqual(receipts[0]['status'],'incomplete')

    def test_ollama_transport_timeout_is_not_retried_for_each_board(self):
        boards=[{'rank':i,'second':i*12,'bytes':b'fake-jpeg',
                 'tile_count':12,'tile_times':list(range(i*12,i*12+12)),
                 'grid_cols':4,'grid_rows':3} for i in range(4)]
        error=pv.VisionServiceError('ollama_request_timeout','本地模型请求超时')
        with patch.object(pv,'_call_local_ollama',side_effect=error) as worker:
            description,reports=pv._analyze_local_storyboards(boards,'qwen3.5:4b')
        self.assertEqual(worker.call_count,1,'a slow two-board request must not trigger three more slow calls')
        self.assertEqual(description,'')
        self.assertEqual([x['modelAttempts'] for x in reports],[1,1,0,0])
        self.assertEqual([x['errorCode'] for x in reports],['ollama_request_timeout']*4)
        self.assertFalse(any(x['status']=='analyzed' for x in reports))
        self.assertTrue(all(x.get('skippedAfterFailure') for x in reports[2:]))

    def test_single_board_transport_failure_stops_following_repair(self):
        boards=[{'rank':i,'second':i*12,'bytes':b'fake-jpeg',
                 'tile_count':12,'tile_times':list(range(i*12,i*12+12)),
                 'grid_cols':4,'grid_rows':3} for i in range(2)]
        def infer(frames,_model):
            if len(frames)==2:raise ValueError('批量分镜标题缺失或重复')
            raise pv.VisionServiceError('ollama_connection_failed','服务连接中断')
        with patch.object(pv,'_call_local_ollama',side_effect=infer) as worker:
            _,reports=pv._analyze_local_storyboards(boards,'qwen3.5:4b')
        self.assertEqual(worker.call_count,2,'one malformed batch and one failed repair; no subsequent model call')
        self.assertEqual([r['modelAttempts'] for r in reports],[2,1])
        self.assertNotEqual(reports[1]['status'],'analyzed')
        self.assertEqual(reports[0]['errorCode'],'ollama_connection_failed')

    def test_qwen4b_48_frames_paired_with_only_failed_board_repaired(self):
        boards=[{'rank':i,'second':i*12,'bytes':bytes([65+i]),'tile_count':12,
                 'tile_times':list(range(i*12,i*12+12)),'grid_cols':4,'grid_rows':3} for i in range(4)]
        calls=[]
        def cells(b):
            if b['rank']==1:return 'R1C1：游戏界面出现倒计时01:30。'
            return '\n'.join(f'R{j//4+1}C{j%4+1}：屏幕显示12:45，提示等待10秒。' for j in range(12))
        def infer(group,model):
            calls.append([b['rank'] for b in group])
            return '\n'.join(f'分镜图 {b["rank"]+1}：\n{cells(b)}' for b in group)
        with patch.object(pv,'_call_local_ollama',side_effect=infer):
            text,reports=pv._analyze_local_storyboards(boards,'qwen3.5:4b')
        self.assertEqual(calls,[[0,1],[1],[2,3]])
        self.assertEqual([r['status'] for r in reports],['analyzed','incomplete','analyzed','analyzed'])
        self.assertEqual([r['modelAttempts'] for r in reports],[1,2,1,1])
        self.assertEqual(reports[1]['partialCells'][0]['time'],12)
        self.assertIn('屏幕显示12:45',text)

    def test_qwen2b_one_image_per_request_keeps_partial_and_real_times(self):
        for count in (1,2,4):
            with self.subTest(count=count):
                boards=[{'rank':i,'second':i*12,'bytes':bytes([65+i]),'tile_count':12,
                         'tile_times':list(range(i*12,i*12+12)),'grid_cols':4,'grid_rows':3} for i in range(count)]
                calls=[]
                def infer(group,model):
                    self.assertEqual(model,'qwen3.5:2b')
                    self.assertEqual(len(group),1)
                    b=group[0];calls.append(b['rank'])
                    # The real 2B debug reply omitted column 4 of every row.
                    return '\n'.join(f'R{j//4+1}C{j%4+1}：画面可见文字12:20。'
                                     for j in range(12) if b['rank']!=1 or j%4!=3)
                with patch.object(pv,'_call_local_ollama',side_effect=infer):
                    _,reports=pv._analyze_local_storyboards(boards,'qwen3.5:2b')
                self.assertEqual(calls,list(range(count)))
                self.assertEqual([r['modelAttempts'] for r in reports],[1]*count)
                self.assertEqual(reports[0]['inferencePath'],'single')
                self.assertEqual(reports[0]['status'],'analyzed')
                if count>1:
                    self.assertEqual(reports[1]['status'],'incomplete')
                    self.assertEqual(reports[1]['parseDiagnostics']['missingCellIndices'],[4,8,12])
                    self.assertEqual(len(reports[1]['partialCells']),9)
                    self.assertEqual(reports[1]['partialCells'][0]['time'],12)

    def test_qwen2b_transport_failure_never_calls_remaining_boards(self):
        boards=[{'rank':i,'second':i*12,'bytes':b'fake-jpeg','tile_count':12,
                 'tile_times':list(range(i*12,i*12+12)),'grid_cols':4,'grid_rows':3} for i in range(4)]
        error=pv.VisionServiceError('ollama_request_timeout','本地模型请求超时')
        with patch.object(pv,'_call_local_ollama',side_effect=error) as worker:
            text,reports=pv._analyze_local_storyboards(boards,'qwen3.5:2b')
        self.assertEqual(worker.call_count,1)
        self.assertEqual(len(worker.call_args.args[0]),1)
        self.assertEqual(text,'')
        self.assertEqual([r['modelAttempts'] for r in reports],[1,0,0,0])
        self.assertTrue(all(r['errorCode']=='ollama_request_timeout' for r in reports))
        self.assertTrue(all(r.get('skippedAfterFailure') for r in reports[1:]))

    def test_presentation_variants_mixed_clocks_and_explicit_unknown(self):
        b={'rank':0,'second':11,'tile_times':[11,16,22],'grid_cols':3,'grid_rows':1}
        raw='以下是画面观察：\n## 分镜图 1：画面如下\n- **R1 C1** [00:11]：白底。\n可见黄色文字。\nR1C2：鸟类图案。\nR1C3：未识别。\n**视觉记忆摘要：**鸟类图片。'
        with patch.object(pv,'_call_local_ollama',return_value=raw):
            _,reports=pv._analyze_local_storyboards([b],'qwen3.5:2b')
        r=reports[0];self.assertEqual(r['status'],'incomplete')
        self.assertEqual(r['parseDiagnostics']['unknownCells'],1)
        self.assertEqual(r['parseDiagnostics']['missingCellIndices'],[3])
        self.assertEqual(len(r['partialCells']),2)
        self.assertIn('可见黄色文字',r['partialCells'][0]['description'])
        good=raw.replace('未识别。','树叶。')
        with patch.object(pv,'_call_local_ollama',return_value=good):
            _,r=pv._analyze_local_storyboards([b],'qwen3.5:4b')
        self.assertEqual(r[0]['status'],'analyzed')
        for bad in (good.replace('[00:11]','[00:16]'),good.replace('R1C3：','R1C2：'),good.replace('R1C3：','R9C9：')):
            self.assertIsNone(pv._normalize_board_cells(bad,b))

    def test_visible_clocks_are_not_sample_anchors_but_wrong_structural_time_is(self):
        b={'rank':1,'second':207,'tile_times':[207,241],'grid_cols':2,'grid_rows':1,'tile_count':2,'bytes':b'jpeg'}
        good='分镜图2：\nR1C1：画面时钟12:45。\nR1C2：屏幕提示等待10秒。\n视觉记忆摘要：出现01:30的倒计时。'
        for raw,expected in [(good,True),(good.replace('分镜图2','分镜图1'),False),
                             (good.replace('R1C1：','R1C1 [00:11]：'),False),
                             ('R1C1 [04:01]：画面。\nR1C2 [03:27]：画面。',False),
                             ('R1C1 [03:27]：时钟12:45。\nR1C2 [04:01]：等待10秒。',True)]:
            with self.subTest(raw=raw),patch.object(pv,'_call_local_ollama',return_value=raw):
                _,rows=pv._analyze_local_storyboards([b],'qwen3.5:2b')
                self.assertEqual(rows[0]['status']=='analyzed',expected)

    def test_cached_thumbnail_novelty_matches_greedy_ranking_without_veto(self):
        rng=random.Random(2048)
        rows=[]
        for i in range(65):
            tile=Image.new('RGB',(60,36),tuple(rng.randrange(256) for _ in range(3)))
            rows.append({'index':i,'second':i*3.0,'tile':tile})
        anchors=[0,5,10,15,20,25,30,35,40,45,50,55]
        wanted=24
        # Independent greedy oracle: novelty ranks candidates but does not veto them.
        by_idx={x['index']:x for x in rows}
        chosen=list(dict.fromkeys(anchors))[:wanted]
        thumbs={k:v['tile'].resize((24,24),Image.Resampling.BILINEAR).convert('RGB')
                for k,v in by_idx.items()}
        span=max(1.,max(x['second'] for x in rows)-min(x['second'] for x in rows))
        while len(chosen)<wanted:
            options=[]
            for k,v in by_idx.items():
                if k in chosen:continue
                novelty=min((pv._thumb_difference(thumbs[k],thumbs[old]) for old in chosen),default=1.)
                separation=min((abs(v['second']-by_idx[old]['second']) for old in chosen),default=span)
                score=novelty+0.065*min(1.,separation/(span/max(1,wanted)))
                options.append((score,novelty,-k,k))
            if not options:break
            chosen.append(max(options)[-1])
        optimized=pv._select_board_tiles(rows,anchors,slots=30,wanted=wanted)
        self.assertEqual([x['index'] for x in optimized],sorted(chosen))

    def test_similar_preview_tiles_fill_requested_count_with_distinct_times(self):
        rows=[{'index':i,'second':i//2,'tile':Image.new('RGB',(40,22),'gray')} for i in range(100)]
        for wanted in (24,48):
            selected=pv._select_board_tiles(rows,list(range(12)),slots=100,wanted=wanted)
            self.assertEqual(len(selected),wanted)
            self.assertEqual(len({r['second'] for r in selected}),wanted)
            self.assertTrue(all(r in rows for r in selected))
        selected=pv._select_board_tiles(rows[:6],list(range(6)),slots=100,wanted=24)
        self.assertEqual(len(selected),3)

    def test_thumbnail_comparison_count_is_linear_in_selected_frames(self):
        rng=random.Random(42)
        rows=[{'index':i,'second':i,'tile':Image.new('RGB',(40,22),
                tuple(rng.randrange(256) for _ in range(3)))} for i in range(280)]
        original=pv._thumb_difference
        with patch.object(pv,'_thumb_difference',wraps=original) as counter:
            result=pv._select_board_tiles(rows,list(range(12)),slots=100,wanted=48)
        self.assertLessEqual(len(result),48)
        self.assertLess(counter.call_count,280*50,
            'recomputing differences for all selected pairs would be quadratic')

    def test_both_boards_get_one_bounded_request_and_independent_receipts(self):
        def infer(boards, model):
            self.assertEqual(len(boards), 2)
            return '\n'.join(f'分镜图{i+1}：\n{self.render_board(b)}'
                             for i,b in enumerate(boards))
        out, calls = self.run_preview(infer)
        self.assertEqual(out['status'],'analyzed',out)
        self.assertEqual(len(calls),1)
        self.assertEqual(len(calls[0].args[0]),2)
        self.assertNotEqual(calls[0].args[0][0]['bytes'],calls[0].args[0][1]['bytes'])
        self.assertEqual([r['status'] for r in out['visionBoardReceipts']],['analyzed','analyzed'])
        self.assertEqual([r['inferencePath'] for r in out['visionBoardReceipts']],['paired','paired'])
        self.assertEqual([r['modelAttempts'] for r in out['visionBoardReceipts']],[1,1])
        self.assertEqual(out['visionBoardReceipts'][0]['times'],out['times'][:12])
        self.assertEqual(out['visionBoardReceipts'][1]['times'],out['times'][12:24])
        self.assertIn('分镜图1',out['description'])
        self.assertIn('分镜图2',out['description'])

    def test_complete_paired_response_with_summary_citations_is_not_retried(self):
        def infer(boards,_model):
            self.assertEqual(len(boards),2)
            return '\n'.join(
                f'分镜图{b["rank"]+1}：\n{self.render_board(b)}\n'
                '视觉记忆摘要：R1C1 与 R3C4 的画面有可见变化。'
                for b in boards)
        result,calls=self.run_preview(infer)
        self.assertEqual(result['status'],'analyzed',result)
        self.assertEqual([r['status'] for r in result['visionBoardReceipts']],['analyzed']*2)
        self.assertEqual([r['modelAttempts'] for r in result['visionBoardReceipts']],[1,1])
        self.assertEqual(len(calls),1,'summary references must not cause another Ollama request')

    def test_truncated_second_board_recovers_only_second_and_never_uses_partial(self):
        def infer(boards,model):
            if len(boards)==2:
                return ('分镜图1：\n'+self.render_board(boards[0])+\
                    '\n分镜图2：\nR1C1 ['+pv._board_clock(boards[1]['tile_times'][0])+']：未完成')
            self.assertEqual(boards[0].get('rank'),1)
            return self.render_board(boards[0])
        out, calls=self.run_preview(infer)
        self.assertEqual(out['status'],'analyzed',out)
        self.assertEqual([len(c.args[0]) for c in calls],[2,1])
        self.assertEqual([r['modelAttempts'] for r in out['visionBoardReceipts']],[1,2])
        self.assertEqual(out['visionBoardReceipts'][1]['inferencePath'],'single-recovery')

    def test_second_board_failure_does_not_claim_complete_visual(self):
        def infer(boards,model):
            if len(boards)==2:
                return ('分镜图1：\n'+self.render_board(boards[0])+\
                    '\n分镜图2：\nR1C1 ['+pv._board_clock(boards[1]['tile_times'][0])+']：未完成')
            return '9. 90.0秒：'
        out,calls=self.run_preview(infer)
        self.assertEqual([len(c.args[0]) for c in calls],[2,1])
        self.assertEqual(out['status'],'vision_incomplete')
        self.assertNotIn('description',out)
        self.assertEqual([r['status'] for r in out['visionBoardReceipts']],['analyzed','incomplete'])
        self.assertIn('分镜图1',out['visionPartialDescription'])
        self.assertNotIn('分镜图2',out['visionPartialDescription'])
        self.assertEqual(out['visionBoardReceipts'][1]['errorCode'],'vision_board_truncated')
        self.assertNotIn('9. 90.0',str(out['visionBoardReceipts'][1]))

    def test_second_board_cannot_cite_first_board_time(self):
        def infer(boards,model):
            if len(boards)==2:
                return ('分镜图1：\n'+self.render_board(boards[0])+\
                    '\n分镜图2：\nR1C1 [00:10]：错误地复用第一张分镜时刻')
            return 'R1C1 [00:10]：错误地复用第一张分镜时刻'
        out,calls=self.run_preview(infer)
        self.assertEqual(out['status'],'vision_incomplete')
        self.assertEqual([len(c.args[0]) for c in calls],[2,1])
        self.assertEqual(out['visionBoardReceipts'][1]['errorCode'],'vision_board_time_mismatch')

    def test_grid_time_swap_is_rejected_even_with_all_cell_ids_present(self):
        board={'second':10,'tile_times':list(range(10,22)),'grid_cols':4,'grid_rows':3}
        rows=self.render_board(board).splitlines()
        rows[0]=rows[0].replace('[00:10]','[00:11]')
        rows[1]=rows[1].replace('[00:11]','[00:10]')
        self.assertTrue(pv._local_board_grid_valid('\n'.join(rows),board))
        self.assertTrue(pv._local_board_time_valid('\n'.join(rows),board['tile_times']))
        self.assertFalse(pv._local_board_cell_times_valid('\n'.join(rows),board))

    def test_batch_needs_distinct_section_headers_before_accepting_either_board(self):
        boards=[{'rank':0},{'rank':1}]
        with self.assertRaisesRegex(ValueError,'分镜标题'):
            pv._split_storyboard_batch('R1C1 [00:10]：模糊\n分镜图2：\n画面',boards)
        with self.assertRaisesRegex(ValueError,'分镜标题'):
            pv._split_storyboard_batch('分镜图1：\n画面\n分镜图1：\n重复',boards)

    def test_local_batch_carries_both_images_and_combined_generation_budget(self):
        import base64
        class Reply:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def read(self,n):return json.dumps({'message':{'content':'batch test answer'},'done_reason':'stop'}).encode()
        class Opener:
            def open(self,req,timeout=None):
                data=json.loads(req.data)
                self_outer.assertEqual(len(data['messages'][0]['images']),2)
                self_outer.assertEqual(data['messages'][0]['images'],[
                    base64.b64encode(b'A').decode(),base64.b64encode(b'B').decode()])
                self_outer.assertIn('多张独立分镜图',data['messages'][0]['content'])
                self_outer.assertGreaterEqual(data['options']['num_predict'],12288)
                return Reply()
        self_outer=self
        base={'tile_count':12,'tile_times':list(range(12)),'grid_cols':4,'grid_rows':3}
        boards=[dict(base,rank=i,second=i*12,bytes=bytes([65+i])) for i in range(2)]
        with patch('urllib.request.build_opener',return_value=Opener()):
            self.assertEqual(pv._call_local_ollama(boards,'qwen3.5:4b'),'batch test answer')

    def test_full_48_frames_never_exceeds_two_images_per_model_call(self):
        boards=[{'rank':i,'second':i*12,'bytes':bytes([65+i]),
                 'tile_count':12,'tile_times':list(range(i*12,i*12+12)),
                 'grid_cols':4,'grid_rows':3} for i in range(4)]
        calls=[]
        def infer(group,model):
            calls.append([b['rank'] for b in group])
            return '\n'.join(f'分镜图{b["rank"]+1}：\n{self.render_board(b)}' for b in group)
        with patch.object(pv,'_call_local_ollama',side_effect=infer):
            _,receipts=pv._analyze_local_storyboards(boards,'qwen3.5:4b')
        self.assertEqual(calls,[[0,1],[2,3]])
        self.assertEqual([r['status'] for r in receipts],['analyzed']*4)
        self.assertEqual([r['modelAttempts'] for r in receipts],[1]*4)

    def test_long_video_clock_over_99_minutes_remains_valid(self):
        board={'second':6010,'grid_cols':4,'grid_rows':3,'tile_times':list(range(6010,6022))}
        response=self.render_board(board)
        self.assertTrue(pv._local_board_time_valid(response,board['tile_times']))
        self.assertTrue(pv._local_board_cell_times_valid(response,board))

    def test_ollama_length_finish_is_rejected(self):
        class Response:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def read(self,n):return json.dumps({'message':{'content':'1. 00:10：画面'},'done_reason':'length','done':True}).encode()
        class Opener:
            def open(self,req,timeout=None):
                self.assertTrue(False)
        class FakeOpener:
            def open(self,req,timeout=None):return Response()
        board={'second':10,'bytes':b'fakeimage','tile_count':12,'tile_times':list(range(10,22)),'rank':0}
        with patch('urllib.request.build_opener',return_value=FakeOpener()):
            with self.assertRaisesRegex(ValueError,'长度限制'):
                pv._call_local_ollama([board],'qwen3.5:4b')

    def test_grid_metadata_has_exact_row_col_mapping(self):
        class Reply:
            def __enter__(self):return self
            def __exit__(self,*_):pass
            def read(self,n):return json.dumps({'message':{'content':'\n'.join(f'R{i//4+1}C{i%4+1} [{pv._board_clock(t)}] 看不清。' for i,t in enumerate([10,25,35,40,55,65,70,80,90,115,120,131]))},'done_reason':'stop'}).encode()
        class Opener:
            def open(self,req,timeout=None):
                reqdata=json.loads(req.data)
                message=reqdata['messages'][0]
                selfOuter.assertEqual(len(message['images']),1)
                selfOuter.assertIn('R1C1 R1C2 R1C3 R1C4\nR2C1 R2C2 R2C3 R2C4\nR3C1 R3C2 R3C3 R3C4',message['content'])
                selfOuter.assertIn('最后一个格号是 R3C4',message['content'])
                selfOuter.assertIn('不要继续编列号',message['content'])
                selfOuter.assertNotIn('R2C2=[01:05]',message['content'])
                selfOuter.assertGreaterEqual(reqdata['options']['num_predict'],1200)
                return Reply()
        selfOuter=self
        board={'second':10,'bytes':b'fakeimage','tile_count':12,'tile_times':[10,25,35,40,55,65,70,80,90,115,120,131],'rank':0}
        with patch('urllib.request.build_opener',return_value=Opener()):
            answer=pv._call_local_ollama([board],'qwen3.5:4b')
        self.assertIn('R2C2 [01:05]',answer)
        self.assertTrue(pv._local_board_cell_times_valid(answer,board))

    def test_rc2_generated_board_labels_match_actual_grid(self):
        from PIL import ImageDraw
        import adaptive_video as av
        calls=[]
        original=ImageDraw.ImageDraw.text
        def record(self,xy,text,*args,**kwargs):
            calls.append((xy,text))
            return original(self,xy,text,*args,**kwargs)
        items=[{'tile':Image.new('RGB',(96,54),'gray'),'image':Image.new('RGB',(96,54),'gray'),'second':i} for i in range(12)]
        with patch.object(ImageDraw.ImageDraw,'text',record):
            for make in (pv._make_preview_boards,av._make_storyboards):
                calls.clear()
                board=make(items)[0]
                self.assertEqual([label for _,label in calls],[f'R{i//4+1}C{i%4+1} 00:{i:02d}' for i in range(12)])
                self.assertEqual(board['tile_times'],list(range(12)))
                self.assertEqual(board['grid_cols'],4)
        board=pv._make_preview_boards(items[:6],6)[0]
        self.assertEqual((board['grid_rows'],board['grid_cols'],board['tile_count']),(2,4,6))

    def test_short_tail_boards_have_only_actual_columns_and_no_empty_rows(self):
        from PIL import Image, ImageDraw
        from io import BytesIO
        import adaptive_video as av
        calls=[]
        original=ImageDraw.ImageDraw.text
        def record(self,xy,text,*args,**kwargs):
            calls.append(text)
            return original(self,xy,text,*args,**kwargs)
        for count in range(1,13):
            items=[{'tile':Image.new('RGB',(96,54),'gray'),'image':Image.new('RGB',(96,54),'gray'),'second':i*6} for i in range(12+count)]
            for make in (pv._make_preview_boards,av._make_storyboards):
                with self.subTest(count=count,make=make.__name__):
                    calls.clear()
                    with patch.object(ImageDraw.ImageDraw,'text',record):
                        full,tail=make(items)
                    cols=min(4,count)
                    rows=(count+cols-1)//cols
                    self.assertEqual((full['grid_cols'],full['grid_rows'],full['tile_count']),(4,3,12))
                    self.assertEqual((tail['grid_cols'],tail['grid_rows'],tail['tile_count']),(cols,rows,count))
                    self.assertEqual(full['tile_times']+tail['tile_times'],[i*6 for i in range(12+count)])
                    with Image.open(BytesIO(full['bytes'])) as jpg:
                        self.assertEqual(jpg.size,(384,222))
                    with Image.open(BytesIO(tail['bytes'])) as jpg:
                        self.assertEqual(jpg.size,(96*cols,74*rows))
                    self.assertEqual(calls[12:],[f'R{i//cols+1}C{i%cols+1} {((12+i)*6)//60:02d}:{((12+i)*6)%60:02d}' for i in range(count)]+['NO FRAME']*(rows*cols-count))
                    answer='\n'.join(f'R{i//cols+1}C{i%cols+1}：画面内容。' for i in range(count))
                    receipt,diagnostic,error=pv._parse_board_receipt(answer,tail)
                    self.assertIsNone(error,(diagnostic,answer))
                    self.assertEqual(receipt['status'],'analyzed')
                    if count<rows*cols:
                        extra=answer+f'\nR{count//cols+1}C{count%cols+1}：NO FRAME'
                        _,diagnostic,error=pv._parse_board_receipt(extra,tail)
                        self.assertEqual(diagnostic['reason'],'unknown-cell-id')
                        self.assertEqual(error,'vision_board_grid_mismatch')
                    if count==2:
                        self.assertIn('[01:12]',receipt['description'])
                        self.assertIn('[01:18]',receipt['description'])
                        wrong=answer+'\nR1C3：不存在的画面。\nR1C4：不存在的画面。'
                        _,diagnostic,error=pv._parse_board_receipt(wrong,tail)
                        self.assertEqual(diagnostic['reason'],'unknown-cell-id')
                        self.assertEqual(error,'vision_board_grid_mismatch')

    def test_rc2_invalid_extra_grid_stays_invalid(self):
        board={'second':10,'tile_times':list(range(10,22)),'grid_cols':4,'grid_rows':3}
        valid=self.render_board(board)
        self.assertTrue(pv._local_board_grid_valid(valid,board))
        self.assertFalse(pv._local_board_grid_valid(valid+'\nR3C5：不存在的格子',board))

    def test_floored_grid_timestamp_matches_fractional_source_index(self):
        self.assertTrue(pv._local_board_time_valid('R2C2 [01:05] 在楼梯附近。',[65.4]))
        self.assertTrue(pv._local_board_time_valid('65秒：人物移动。',[65.4]))
        self.assertFalse(pv._local_board_time_valid('R2C2 [01:06] 在楼梯附近。',[65.4]))

if __name__=='__main__':unittest.main()


def test_raw_model_answer_only_in_isolated_owner_debug():
    b={'rank':0,'second':11,'tile_times':[11,16],'grid_cols':2,'grid_rows':1}
    raw='R1 C1：可见鸟类图片。\nR1 C2：未识别。'
    for flag in ('0','1'):
        with patch.dict(os.environ,{'DSH_OWNER_VIDEO_DEBUG_STAGE':flag}),patch.object(pv,'_owner_debug_deadline',return_value=None),patch.object(pv,'_call_local_ollama',return_value=raw):
            _,r=pv._analyze_local_storyboards([b],'qwen3.5:2b')
        assert ('debugRawAttempts' in r[0])==(flag=='1')
        if flag=='1':assert r[0]['debugRawAttempts'][0]['text']==raw
        assert r[0]['status']=='incomplete'


def test_failed_raw_handoff_preserves_original_without_receipt_leak(tmp_path):
    import json
    b={'rank':0,'second':11,'tile_times':[11,16],'grid_cols':2,'grid_rows':1}
    raw='R1 C1：原文。\nR9C9：错误格号。'
    attempts=[]
    with patch.dict(os.environ,{'DSH_OWNER_VIDEO_DEBUG_STAGE':'0'}),patch.object(pv,'_owner_debug_deadline',return_value=None),patch.object(pv,'_call_local_ollama',return_value=raw):
        _,receipts=pv._analyze_local_storyboards([b],'qwen3.5:2b',_diagnostic_attempts=attempts)
    assert receipts[0]['status']=='incomplete'
    assert 'debugRawAttempts' not in receipts[0]
    assert attempts[0]['text']==raw
    capture={'id':'a'*32,'bvid':'BV1234567890'}
    folder=tmp_path/'vision-perception-captures'/capture['id'];folder.mkdir(parents=True)
    (folder/'receipt.json').write_text(json.dumps(capture),encoding='utf8')
    pv._save_failed_storyboard_raw(tmp_path,capture,attempts)
    assert json.loads((folder/'failed-storyboard.vision').read_text(encoding='utf8'))['attempts'][0]['text']==raw
