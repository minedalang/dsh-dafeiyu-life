import importlib.util
import unittest
import json
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'lib'))
spec=importlib.util.spec_from_file_location('vision_dsh_for_tests',ROOT/'test'/'fixtures'/'retired-headless'/'vision_dsh.py')
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def configured(tmp_path):
    rows=[]
    for ident in module._HEADLESS_DENY_TOOLS:
        rows.extend([f'- id: {ident}','  disabled: true',''])
    for ident in ('credentials','authorization','deepseek-account'):
        rows.extend([f'- id: {ident}','  disabled: false',''])
    rows.extend(['- insert:','    - id: mcp-bili-vision-readonly',"      name: '@deepseek-ai/dsh-mcp-client'",'      config:','        serverName: bilivision','        transport: stdio','        env:',"          BILI_MCP_TOOLS: 'bili_preview_vision'", "          BILI_VISION_CHILD: '1'",''])
    (tmp_path/'headless-vision-overlay.yml').write_text('\n'.join(rows),encoding='utf8')
    args=[sys.executable,'--profile','headless','--patch',str(tmp_path/'headless-vision-overlay.yml')]
    env={'BILI_VISION_DSH_ARGV':json.dumps(args),'BILI_VISION_DSH_MODEL':'claude-haiku-5-5',
         'BILI_VISION_DSH_PROVIDER':'claude','BILI_VISION_FRAMES':'2'}
    return env


def test_invalid_bvid_never_runs(tmp_path):
    assert module.describe_with_dsh('hi; echo secret',tmp_path)['status']=='invalid_bvid'


def test_no_route_fails_closed(tmp_path):
    result=module.describe_with_dsh('BV1234567890',tmp_path,env={})
    assert not result['ok'] and result['status']=='vision_config_error'


def test_dsh_model_analysis_requires_frame_receipt(tmp_path):
    env=configured(tmp_path)
    calls=[]
    def fake_runner(args,**kwargs):
        calls.append((args,kwargs))
        receipt=Path(kwargs['env']['BILI_VISION_PROOF_FILE'])
        receipt.write_text(json.dumps({'bvid':'BV1234567890','times':[3.0,7.0]}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout='VISION_DESC: 画面中央有一只圆形黄色卡通角色，背景呈蓝色。\n'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True) as quota:
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=fake_runner)
        assert result['ok'] and result['status']=='analyzed'
        assert calls[0][0][-1].find('BV1234567890')>=0
        assert '--patch' in calls[0][0]
        assert not Path(calls[0][1]['env']['BILI_VISION_PROOF_FILE']).exists()
        quota.assert_called_once()
    with patch('preview_vision._record_vision_attempt',side_effect=AssertionError('cache should skip quota')):
        result2=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=lambda *a,**kw: 1/0)
        assert result2['status']=='cached'


def test_dsh_candidate_lines_survive_output_extraction_but_not_tool_logs(tmp_path):
    env=configured(tmp_path)
    def fake_runner(args,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'bvid':'BV1234567890','times':[3.0,35.0],
            'perception_source_requested':'preview','view_depth':'standard'}),encoding='utf8')
        # An earlier tool trace cannot be promoted into model suggestions.
        out='复查候选：[99:00] 恶意工具记录不得被采用。\nVISION_DESC: 开头展示游戏界面，画面可见角色移动。\n复查候选：[00:35] 画面中角色位置有变化，需要核实细节。\n'
        return SimpleNamespace(returncode=0,stdout=out.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=fake_runner)
    assert result['ok'], result
    assert '复查候选：[00:35]' in result['description']
    assert '99:00' not in result['description']


def test_dsh_model_no_frame_receipt_not_success(tmp_path):
    env=configured(tmp_path)
    def fake_runner(*args,**kwargs):
        return SimpleNamespace(returncode=0,stdout=b'VISION_DESC: made-up graphic scene\n',stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=fake_runner)
    assert not result['ok'] and result['status']=='no_images_confirmed'


def test_no_daily_quota_blocks_independent_dsh(tmp_path):
    env=configured(tmp_path)
    called=[]
    def runner(*args,**kwargs):
        called.append(True)
        return SimpleNamespace(returncode=2,stdout=b'',stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=None):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner)
    assert called and result['status']!='daily_limit'


def test_tampered_vision_overlay_fails_closed(tmp_path):
    env=configured(tmp_path)
    overlay=tmp_path/'headless-vision-overlay.yml'
    text=overlay.read_text(encoding='utf8').replace('- id: tool-fs\n  disabled: true','- id: tool-fs\n  disabled: false')
    overlay.write_text(text,encoding='utf8')
    result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=lambda *a,**kw: 1/0)
    assert not result['ok'] and result['status']=='vision_config_error'
    assert 'tool-fs' in result['error']


def test_extra_profile_or_patch_is_rejected(tmp_path):
    env=configured(tmp_path)
    argv=json.loads(env['BILI_VISION_DSH_ARGV'])
    argv.extend(['--patch',str(tmp_path/'headless-vision-overlay.yml')])
    env['BILI_VISION_DSH_ARGV']=json.dumps(argv)
    result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=lambda *a,**kw: 1/0)
    assert not result['ok'] and result['status']=='vision_config_error'


def test_preview_only_does_not_need_key_or_debug(tmp_path):
    import preview_vision
    # Malformed BV should stop before network, even with prefetch-only mode.
    r=preview_vision.analyze_preview('INVALID',tmp_path,prefetch_only=True,enabled=False,debug=False)
    assert not r['ok'] and r['error']=='BV号格式不正确'


def test_custom_prompt_uses_same_independent_model_and_invalidates_cache(tmp_path):
    import base64
    env=configured(tmp_path)
    env['BILI_VISION_PROMPT_B64']=base64.b64encode('优先观察角色动作与表情'.encode('utf8')).decode('ascii')
    calls=[]
    def fake_runner(args,**kwargs):
        calls.append(args[-1])
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({'bvid':'BV1234567890','times':[6.0]}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout='VISION_DESC: 画面里一只绿色卡通角色正挥动手臂。\n'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        assert module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=fake_runner)['ok']
        assert '优先观察角色动作与表情' in calls[0]
        # Switching the instruction must not reuse a different instruction's observation.
        env['BILI_VISION_PROMPT_B64']=base64.b64encode('只观察画面可读文字'.encode('utf8')).decode('ascii')
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=fake_runner)
        assert result['status']=='analyzed' and len(calls)==2


def test_dsh_focused_window_receipt_is_bound_to_requested_window(tmp_path):
    env=configured(tmp_path)
    expected={'startSeconds':21.0,'endSeconds':51.0}
    seen=[]
    def fake_runner(args,**kwargs):
        seen.append(args[-1])
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(
            json.dumps({'bvid':'BV1234567890','times':[30.0,40.0],
                        'focus_window':expected}),encoding='utf8')
        return SimpleNamespace(returncode=0,
            stdout='VISION_DESC: 第30秒和第40秒分别显示两幅不同的卡通画面。\n'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=fake_runner,focus_start=21,focus_end=51)
        assert result['ok'] is True
        assert result['focus_window']==expected
        assert 'focus_start_seconds=21.0' in seen[0]
        assert 'focus_end_seconds=51.0' in seen[0]
        # Cached focused proof does not authorize an ordinary full-video observation.
        ordinary=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=lambda *_a,**_kw: SimpleNamespace(returncode=2,stdout=b'',stderr=b''))
        assert ordinary['ok'] is False
    def wrong_focus(args,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(
            json.dumps({'bvid':'BV1234567890','times':[30], 'focus_window':None}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout='VISION_DESC: 不应接受的结果\n'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        mismatched=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=wrong_focus,focus_start=30,focus_end=40)
        assert not mismatched['ok'] and mismatched['status']=='no_images_confirmed'


def test_dsh_adaptive_vision_binds_proof_source_and_never_caches_preview_fallback(tmp_path):
    env=configured(tmp_path)
    calls=[]
    def run_real(argv,**kw):
        calls.append(argv[-1])
        Path(kw['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'bvid':'BV1234567890','times':[3.0,7.0],
            'perception_source_requested':'adaptive',
            'image_source':'B站公开视频片段（离线解码）',
            'sampling':{'sampler_version':4,'strategy':'decoded-scene-2fps',
                'source_type':'bili-public-playurl-durl','clip_window':{'startSeconds':0,'endSeconds':10},
                'frames_selected':2,'candidates_examined':20}}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout='VISION_DESC: 第三秒与第七秒画面显示不同颜色的动画场景。\n'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        real=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=run_real,perception_source='adaptive')
        assert real['ok'] and real['image_source']=='B站公开视频片段（离线解码）'
        assert 'perception_source=adaptive' in calls[0]
    with patch('preview_vision._record_vision_attempt',side_effect=AssertionError('adaptive cache should be used')):
        cached=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=lambda *_a,**_kw:1/0,perception_source='adaptive')
        assert cached['status']=='cached' and cached['image_source']=='B站公开视频片段（离线解码）'
    # A preview source request must never hit the adaptive result cache.
    with patch('preview_vision._record_vision_attempt',return_value=True):
        ordinary=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=lambda *a,**kw:SimpleNamespace(returncode=1,stdout=b'',stderr=b''))
    assert ordinary['ok'] is False

    def wrong_source(argv,**kw):
        Path(kw['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'bvid':'BV1234567890','times':[4.0],
            'perception_source_requested':'preview',
            'image_source':'B站低清预览'}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout='VISION_DESC: 不应认可的图片观察\n'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        wrong=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=wrong_source,perception_source='adaptive',focus_start=3,focus_end=8)
    assert not wrong['ok'] and wrong['status']=='no_images_confirmed'


def selftest_configured(tmp_path):
    rows=[]
    for ident in module._HEADLESS_DENY_TOOLS:
        rows.extend([f'- id: {ident}','  disabled: true',''])
    for ident in ('credentials','authorization','deepseek-account'):
        rows.extend([f'- id: {ident}','  disabled: false',''])
    rows.extend(['- insert:','    - id: mcp-bili-vision-readonly',"      name: '@deepseek-ai/dsh-mcp-client'",'      config:','        serverName: bilivision','        transport: stdio','        env:',"          BILI_MCP_TOOLS: 'bili_vision_selftest'","          BILI_VISION_SELFTEST_ALLOWED: '1'",
        f"          BILI_VISION_TEST_ASSET: '{ROOT / 'lib' / 'assets' / 'local-vision-selftest-dafeiyu.png'}'",''])
    overlay=tmp_path/'headless-vision-selftest-overlay.yml'
    overlay.write_text('\n'.join(rows),encoding='utf8')
    args=[sys.executable,'--profile','headless','--patch',str(overlay)]
    return {'BILI_VISION_DSH_ARGV':json.dumps(args)}


def test_dsh_image_selftest_reports_mcp_payload_and_unobservable_attachment_bridge(tmp_path):
    env=selftest_configured(tmp_path)
    def fake_runner(args,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'kind':'dafeiyu-selftest',
            'sha256':'a041e0a1ffc95fe91c13d9acc6c48b8a37ddae15a8de910d9ee35975d0ff5c3b',
            'byteLength':515908,'mimeType':'image/png','imageBlocks':1,
        }),encoding='utf8')
        return SimpleNamespace(returncode=0,
            stdout='VISION_TEST_RESULT: 画面中是一只蓝色头发、白色围裙的卡通角色。\n'.encode(),stderr=b'')
    result=module.describe_test_image_with_dsh(tmp_path,env=env,runner=fake_runner)
    assert result['ok'] and result['status']=='awaiting_review'
    assert result['diagnostics']['mcpImage']=={
        'status':'verified','mimeType':'image/png','imageBlocks':1,'byteLength':515908}
    assert result['diagnostics']['attachmentBridge']['status']=='not_observable'
    assert result['diagnostics']['providerApi']['status']=='completed'
    assert result['diagnostics']['modelAnswer']['status']=='returned'
    assert not list((tmp_path/'vision-proof').glob('*.json'))
    assert not list((tmp_path/'vision-proof').glob('*.yml'))


def test_dsh_image_selftest_distinguishes_missing_mcp_proof_and_provider_api_error(tmp_path):
    env=selftest_configured(tmp_path)
    missing=module.describe_test_image_with_dsh(tmp_path,env=env,
        runner=lambda *a,**kw:SimpleNamespace(returncode=0,
            stdout='VISION_TEST_RESULT: 我看见了一只卡通角色。'.encode(),stderr=b''))
    assert not missing['ok'] and missing['status']=='no_image_proof'
    assert missing['diagnostics']['mcpImage']['status']=='not_received'
    assert missing['diagnostics']['providerApi']['status']=='not_confirmed'
    failed=module.describe_test_image_with_dsh(tmp_path,env=env,
        runner=lambda *a,**kw:SimpleNamespace(returncode=1,stdout=b'',
            stderr=b'HTTP 400 invalid_request_error payload too large'))
    assert not failed['ok'] and failed['status']=='headless_launch_failed'
    assert failed['diagnosticCode']=='provider_api'
    assert failed['diagnostics']['providerApi']['diagnosticCode']=='provider_api'
    assert failed['diagnostics']['providerApi']['status']=='not_confirmed'
    assert failed['diagnostics']['modelAnswer']['status']=='not_returned'


def test_dsh_selftest_exit_diagnostics_do_not_misclassify_incidental_mcp_words():
    # A generic mention of MCP is not evidence that MCP startup failed.
    result=module._safe_dsh_headless_diagnostic(b'MCP tool loaded. HTTP 401 authentication failed',b'',1)
    assert result['diagnosticCode']=='provider_auth'
    assert 'API Key' not in result['error']
    unknown=module._safe_dsh_headless_diagnostic(b'MCP tool loaded; unexplained child exit',b'',1)
    assert unknown['diagnosticCode']=='headless_exit_unknown'


def test_dsh_image_selftest_keeps_verified_mcp_receipt_when_child_exits_nonzero(tmp_path):
    env=selftest_configured(tmp_path)
    def failed_after_image(argv,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'kind':'dafeiyu-selftest','sha256':module._SELFTEST_IMAGE_SHA256,
            'byteLength':module._SELFTEST_IMAGE_BYTES,'mimeType':'image/png','imageBlocks':1,
        }),encoding='utf8')
        return SimpleNamespace(returncode=1,stdout=b'',stderr=b'HTTP 400 invalid_request_error payload too large')
    result=module.describe_test_image_with_dsh(tmp_path,env=env,runner=failed_after_image)
    assert not result['ok'] and result['status']=='headless_launch_failed'
    assert result['diagnostics']['mcpImage']['status']=='verified'
    assert result['diagnostics']['mcpImage']['byteLength']==module._SELFTEST_IMAGE_BYTES
    assert result['diagnostics']['providerApi']['status']=='failed'
    assert result['diagnostics']['modelAnswer']['status']=='not_returned'
    assert 'MCP 已成功返回固定图片' in result['error']


def test_dsh_image_selftest_keeps_verified_mcp_receipt_when_child_times_out(tmp_path):
    env=selftest_configured(tmp_path)
    def timeout_after_image(argv,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'kind':'dafeiyu-selftest','sha256':module._SELFTEST_IMAGE_SHA256,
            'byteLength':module._SELFTEST_IMAGE_BYTES,'mimeType':'image/png','imageBlocks':1,
        }),encoding='utf8')
        raise module.subprocess.TimeoutExpired(argv,180)
    result=module.describe_test_image_with_dsh(tmp_path,env=env,runner=timeout_after_image)
    assert not result['ok'] and result['status']=='timeout'
    assert result['diagnostics']['mcpImage']['status']=='verified'
    assert result['diagnostics']['providerApi']['status']=='timeout'
    assert result['diagnostics']['modelAnswer']['status']=='not_returned'


class TestDshImageSelftestDiagnostics(unittest.TestCase):
    def test_mcp_image_receipt_and_unobservable_bridge_are_separate(self):
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as directory:
            home=Path(directory)
            env=selftest_configured(home)
            def runner(args,**kwargs):
                Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
                    'kind':'dafeiyu-selftest',
                    'sha256':'a041e0a1ffc95fe91c13d9acc6c48b8a37ddae15a8de910d9ee35975d0ff5c3b',
                    'byteLength':515908,'mimeType':'image/png','imageBlocks':1,
                }),encoding='utf8')
                return SimpleNamespace(returncode=0,
                    stdout='VISION_TEST_RESULT: 画面中是一只蓝色头发、白色围裙的卡通角色。\n'.encode(),stderr=b'')
            result=module.describe_test_image_with_dsh(home,env=env,runner=runner)
            self.assertTrue(result['ok'])
            self.assertEqual(result['diagnostics']['mcpImage']['status'],'verified')
            self.assertEqual(result['diagnostics']['mcpImage']['byteLength'],515908)
            self.assertEqual(result['diagnostics']['attachmentBridge']['status'],'not_observable')
            self.assertEqual(result['diagnostics']['providerApi']['status'],'completed')
            self.assertEqual(result['diagnostics']['modelAnswer']['status'],'returned')
            self.assertEqual(list((home/'vision-proof').glob('*.json')),[])
            self.assertEqual(list((home/'vision-proof').glob('*.yml')),[])

    def test_missing_image_proof_is_not_model_visual_success(self):
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as directory:
            home=Path(directory)
            env=selftest_configured(home)
            result=module.describe_test_image_with_dsh(home,env=env,
                runner=lambda *a,**kw:SimpleNamespace(returncode=0,
                    stdout='VISION_TEST_RESULT: 我看见了一只卡通角色。'.encode(),stderr=b''))
            self.assertFalse(result['ok'])
            self.assertEqual(result['status'],'no_image_proof')
            self.assertEqual(result['diagnostics']['mcpImage']['status'],'not_received')
            self.assertEqual(result['diagnostics']['providerApi']['status'],'not_confirmed')

    def test_provider_http_error_is_safely_classified(self):
        from tempfile import TemporaryDirectory
        with TemporaryDirectory() as directory:
            home=Path(directory)
            env=selftest_configured(home)
            result=module.describe_test_image_with_dsh(home,env=env,
                runner=lambda *a,**kw:SimpleNamespace(returncode=1,stdout=b'',
                    stderr=b'HTTP 400 invalid_request_error payload too large'))
            self.assertFalse(result['ok'])
            self.assertEqual(result['diagnosticCode'],'provider_api')
            self.assertEqual(result['diagnostics']['providerApi']['diagnosticCode'],'provider_api')
            self.assertEqual(result['diagnostics']['modelAnswer']['status'],'not_returned')



def test_dsh_migrated_cache_uses_effective_child_env_not_process_env(tmp_path):
    """The explicit media partition must own all reads/writes after relocation."""
    env=configured(tmp_path)
    target=tmp_path/'modelData'
    other=tmp_path/'stale-root'
    env['DSH_MEDIA_CACHE_HOME']=str(target)
    def runner(args,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(
            json.dumps({'bvid':'BV1234567890','times':[3.0],
                        'perception_source_requested':'preview','view_depth':'standard'}),
            encoding='utf8')
        return SimpleNamespace(returncode=0,
            stdout='VISION_DESC: 画面中绿色动画角色在街道上挥手。'.encode(),stderr=b'')
    with patch.dict('os.environ',{'DSH_MEDIA_CACHE_HOME':str(other)}), \
         patch('preview_vision._record_vision_attempt',return_value=True):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner)
        assert result['ok'] is True and result['cacheSaved'] is True
        assert list((target/'vision-cache').glob('*.json'))
        assert not (other/'vision-cache').exists()
        # A subsequent call must read the same chosen partition, never old cache.
        cached=module.describe_with_dsh('BV1234567890',tmp_path,env=env,
            runner=lambda *a,**kw:1/0)
        assert cached['status']=='cached'


def test_dsh_migrated_cache_permission_failure_does_not_discard_visual_receipt(tmp_path):
    env=configured(tmp_path)
    env['DSH_MEDIA_CACHE_HOME']=str(tmp_path/'modelData')
    def runner(args,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(
            json.dumps({'bvid':'BV1234567890','times':[4.0],
                        'perception_source_requested':'preview','view_depth':'standard'}),
            encoding='utf8')
        return SimpleNamespace(returncode=0,
            stdout='VISION_DESC: 蓝色房间内可见一个卡通人物。'.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True), \
         patch('preview_vision._save_vision_cache',return_value='vision_cache_permission_denied') as saver:
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner)
    assert result['ok'] is True and result['status']=='analyzed'
    assert result['cacheSaved'] is False
    assert result['cacheErrorCode']=='vision_cache_permission_denied'
    assert '蓝色房间' in result['description']
    assert saver.call_args.args[0].parent==tmp_path/'modelData'/'vision-cache'
    # Read-only evidence is not silently persisted to the old C-drive root.
    assert not (tmp_path/'vision-cache').exists()


def test_dsh_multiline_final_body_and_sampled_review_candidates():
    text='旧工具日志\nVISION_DESC: 旧回答\nVISION_DESC:\n画面中有黄色鸟。\n下一幅有绿色叶子。\n复查候选：[00:35] 画面中角色位置有变化。\n视觉记忆摘要：绿色叶子与黄色鸟的采样观察。'
    body,candidates,summary=module._extract_final_vision_description(text)
    assert body=='画面中有黄色鸟。\n下一幅有绿色叶子。'
    assert len(candidates)==len(summary)==1
    assert module._extract_final_vision_description('VISION_DESC:\n视觉记忆摘要：只有摘要没有画面观察正文。')[0]==''


def test_dsh_real_layout_two_board_receipts_share_parser_and_cache(tmp_path):
    env=configured(tmp_path);times=[11,16,22,28,51,57,92,120,131,166,172,189,207,241,264,282,299,317,340,357,392,398,427,432]
    proof={'bvid':'BV1234567890','times':times,'sampling':{'sampler_version':14,'strategy':'videoshot-storyboard-stratified','storyboard_count':2,'frames_selected':24,'tiles_per_storyboard':12},
           'boardLayouts':[{'rank':i,'tile_times':times[i*12:(i+1)*12],'grid_cols':4,'grid_rows':3,'tile_count':12} for i in range(2)]}
    raw='VISION_DESC:\n'+'\n'.join(f'## 分镜图 {b+1}：画面如下\n'+(' ' if b==0 else '\n').join(f'格号：R{i//4+1} C{i%4+1}：可见鸟类图片和屏幕文字。' for i in range(12)) for b in range(2))
    def runner(args,**kw):
        Path(kw['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps(proof),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout=raw.encode(),stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        out=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner)
    assert out['status']=='analyzed' and out['cacheSaved']
    assert [r['status'] for r in out['visionBoardReceipts']]==['analyzed','analyzed']
    assert 'R1C1 [03:27]' in out['visionBoardReceipts'][1]['description']
    with patch('preview_vision._record_vision_attempt',side_effect=AssertionError('cache should skip request')):
        cached=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=lambda *a,**kw:1/0)
    assert cached['status']=='cached' and cached['visionBoardReceipts']==out['visionBoardReceipts']
    with patch('preview_vision._record_vision_attempt',return_value=True),patch('preview_vision._save_vision_cache') as save:
        debug=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner,manual_debug=True)
        assert debug['status']=='analyzed' and debug['cacheSaved'] is False
        save.assert_not_called()
    # An incomplete second board keeps the complete first board but must not overwrite a cache.
    raw=raw.rsplit('R3 C4：可见鸟类图片和屏幕文字。',1)[0]+'R3 C4：未识别。'
    with patch('preview_vision._record_vision_attempt',return_value=True),patch('preview_vision._save_vision_cache') as save:
        incomplete=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner,debug_capture=True)
    assert incomplete['status']=='vision_incomplete' and 'description' not in incomplete
    assert [r['status'] for r in incomplete['visionBoardReceipts']]==['analyzed','incomplete']
    assert len(incomplete['visionBoardReceipts'][1]['partialCells'])==11
    save.assert_not_called()
    # A free-form overview, wrong identity or unavailable layout is never invented as a complete board.
    for bad_proof,bad_raw in [(proof,'VISION_DESC:\n第一张分镜展示了鸟类插图。'),({**proof,'boardLayouts':[]},raw),({**proof,'times':list(reversed(times))},raw)]:
        reports,complete=module._dsh_board_receipts(bad_proof,module._extract_final_vision_description(bad_raw)[0]);assert not complete


def test_sampling_failure_receipt_survives_dsh_without_admitting_description(tmp_path):
    env=configured(tmp_path)
    def runner(argv,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'kind':'sampling-failure','status':'video_range_identity_mismatch','bvid':'BV1234567890',
            'focus_window':None,'perception_source_requested':'adaptive','view_depth':'standard'}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout=b'VISION_DESC: fake visual claim',stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner,perception_source='adaptive')
    assert result['ok'] is False and result['status']=='video_range_identity_mismatch'
    assert 'description' not in result
    assert not list((tmp_path/'vision-cache').glob('*.json'))
    assert not list((tmp_path/'vision-proof').glob('*.json'))

def test_sampling_failure_receipt_scope_mismatch_cannot_be_image_proof(tmp_path):
    env=configured(tmp_path)
    def runner(argv,**kwargs):
        Path(kwargs['env']['BILI_VISION_PROOF_FILE']).write_text(json.dumps({
            'kind':'sampling-failure','status':'video_range_identity_mismatch','bvid':'BV1234567891',
            'focus_window':None,'perception_source_requested':'adaptive','view_depth':'standard','times':[1.0]}),encoding='utf8')
        return SimpleNamespace(returncode=0,stdout=b'VISION_DESC: fake visual claim',stderr=b'')
    with patch('preview_vision._record_vision_attempt',return_value=True):
        result=module.describe_with_dsh('BV1234567890',tmp_path,env=env,runner=runner,perception_source='adaptive')
    assert result['ok'] is False and result['status']=='no_images_confirmed'


def current_host_module():
    current_spec=importlib.util.spec_from_file_location('current_host_vision', ROOT/'lib'/'vision_dsh.py')
    current=importlib.util.module_from_spec(current_spec)
    current_spec.loader.exec_module(current)
    return current


def test_host_vision_preserves_two_boards_and_separate_cache(tmp_path):
    current=current_host_module()
    assert not hasattr(current,'describe_with_dsh')
    env=configured(tmp_path)
    env['BILI_HOST_VISION_ROUTE_KEY']='fixture-a'
    env.pop('BILI_VISION_DSH_ARGV')
    times=[11,16,22,28]
    def sample():
        return {'ok':True,'bvid':'BV1234567890','times':times,'focus_window':None,
                'sampling':{'storyboard_count':2,'frames_selected':4},
                'frames':[{'bytes':b'jpeg'+bytes([i]),'second':times[i*2],
                           'tile_times':times[i*2:i*2+2],'grid_cols':2,'grid_rows':1,'tile_count':2} for i in range(2)]}
    calls=[]
    def infer(prompt,images):
        calls.append([f['bytes'] for f in images])
        assert '分镜图 2/2' in prompt
        assert '按采样先后串成连贯的短摘要' in prompt
        return 'VISION_DESC:\n分镜图1：\nR1C1：可见鸟类图片和屏幕文字。\nR1C2：画面中出现绿色叶片。\n视觉记忆摘要：鸟类图案之后出现绿色叶片。\n分镜图2：\nR1C1：可见黄色鸟在树枝上。\nR1C2：鸟的旁边可见蓝色背景。\n视觉记忆摘要：黄色鸟停在树枝上，随后可见蓝色背景。'
    def run(**kw):
        return current.describe_with_host('BV1234567890',tmp_path,sample=sample,infer=infer,env=env,perception_source='preview',view_depth='standard',**kw)
    out=run()
    assert out['status']=='analyzed' and out['cacheSaved'] is True, out
    assert calls==[[b'jpeg\x00',b'jpeg\x01']]
    assert [r['status'] for r in out['visionBoardReceipts']]==['analyzed','analyzed']
    assert 'R1C1 [00:22]' in out['visionBoardReceipts'][1]['description']
    assert '视觉记忆摘要：鸟类图案之后出现绿色叶片。' in out['visionBoardReceipts'][0]['description']
    assert '视觉记忆摘要：黄色鸟停在树枝上，随后可见蓝色背景。' in out['visionBoardReceipts'][1]['description']
    assert out['description'].count('视觉记忆摘要：')==2
    cached=run()
    assert cached['status']=='cached' and len(calls)==1
    assert cached['visionBoardReceipts']==out['visionBoardReceipts']
    assert cached['description']==out['description']
    env['BILI_HOST_VISION_ROUTE_KEY']='fixture-b'
    assert run()['status']=='analyzed' and len(calls)==2
    assert all('-host-v' in f.name for f in (tmp_path/'vision-cache').glob('*.json'))


def test_host_vision_partial_and_failed_sampling_do_not_create_complete_cache(tmp_path):
    current=current_host_module()
    env=configured(tmp_path);env['BILI_HOST_VISION_ROUTE_KEY']='fixture'
    def sample():
        return {'ok':True,'bvid':'BV1234567890','times':[4,8],'focus_window':None,
                'sampling':{'storyboard_count':1,'frames_selected':2},'frames':[
                {'bytes':b'jpeg','second':4,'tile_times':[4,8],'grid_cols':2,'grid_rows':1,'tile_count':2}]}
    out=current.describe_with_host('BV1234567890',tmp_path,sample=sample,infer=lambda *_:'VISION_DESC:\n分镜图1：\nR1C1：可见一只黄色鸟在树枝上。',env=env,perception_source='preview',view_depth='standard')
    assert out['status']=='vision_incomplete' and 'description' not in out,out
    assert not list((tmp_path/'vision-cache').glob('*.json'))
    out=current.describe_with_host('BV1234567890',tmp_path,sample=lambda:{'ok':False,'status':'no_frames'},infer=lambda *_:1/0,env=env,perception_source='preview',view_depth='standard')
    assert out['status']=='no_frames'


def test_host_board_summary_cannot_replace_or_misattribute_visual_cells(tmp_path):
    current=current_host_module()
    env=configured(tmp_path);env['BILI_HOST_VISION_ROUTE_KEY']='summary-scope'
    def sample():
        return {'ok':True,'bvid':'BV1234567890','times':[4,8],'focus_window':None,
                'sampling':{'storyboard_count':1,'frames_selected':2},'frames':[
                {'bytes':b'jpeg','second':4,'tile_times':[4,8],'grid_cols':2,'grid_rows':1,'tile_count':2}]}
    for raw in (
        '视觉记忆摘要：黄色鸟飞过树枝，蓝色背景发生变化。',
        'R1C1：可见黄色鸟。\n视觉记忆摘要：黄色鸟飞过树枝，蓝色背景发生变化。',
        'R1C1：可见黄色鸟。\nR1C2：蓝色背景。\n视觉记忆摘要：R2C3画面出现了另一只鸟。',
    ):
        result=current.describe_with_host('BV1234567890',tmp_path,sample=sample,
            infer=lambda *_:'VISION_DESC:\n分镜图1：\n'+raw,env=env,perception_source='preview',view_depth='standard')
        assert result['status']=='vision_incomplete' and 'description' not in result,result
        assert not list((tmp_path/'vision-cache').glob('*.json'))


def test_host_board_summary_retains_existing_size_bound():
    current=current_host_module()
    observed={'boardLayouts':[{'rank':0,'tile_times':[4,8],'grid_cols':2,'grid_rows':1,'tile_count':2}], 'times':[4,8]}
    body='R1C1：可见黄色鸟。\nR1C2：蓝色背景。\n视觉记忆摘要：'+('相似画面中的鸟类图案，'*20)
    receipts,complete=current._dsh_board_receipts(observed,body)
    assert complete and '视觉记忆摘要：' not in receipts[0]['description'],receipts
    assert 'R1C1 [00:04]' in receipts[0]['description'] and 'R1C2 [00:08]' in receipts[0]['description']


def test_host_missing_summary_is_observable_without_discarding_cells():
    current=current_host_module()
    observed={'boardLayouts':[{'rank':i,'tile_times':[4+8*i,8+8*i],'grid_cols':2,'grid_rows':1,'tile_count':2} for i in range(2)], 'times':[4,8,12,16]}
    body='分镜图1：\nR1C1：黄色鸟。\nR1C2：黄色鸟展翅。\n分镜图2：\nR1C1：白鸟飞过树林。\nR1C2：画面变为鸟笼。\n视觉记忆摘要：画面从飞行的白鸟切换为鸟笼。'
    receipts,complete=current._dsh_board_receipts(observed,body)
    assert complete and [r['parseDiagnostics']['summaryPresent'] for r in receipts]==[False,True]
    assert '视觉记忆摘要：' not in receipts[0]['description']
    assert '视觉记忆摘要：' in receipts[1]['description']
