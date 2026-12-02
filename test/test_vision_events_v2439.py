import importlib.util
import json
from pathlib import Path

def test_manual_preview_logs_success_without_bytes(tmp_path,monkeypatch):
    root=Path(__file__).resolve().parents[1]
    spec=importlib.util.spec_from_file_location('vp_events',root/'lib'/'preview_vision.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    def fake(*args,**kwargs):return {'ok':True,'status':'frames_ready','times':[10,70], 'debug_dir':str(tmp_path/'vision-debug'/'BV1234567890'), 'frames':[{'bytes':b'SECRET'}]}
    monkeypatch.setattr(mod,'_analyze_preview_core',fake)
    result=mod.analyze_preview('BV1234567890',tmp_path,return_frames=True)
    assert result['ok']
    path=next((tmp_path/'vision-events').glob('*.jsonl'))
    content=path.read_text('utf8'); event=json.loads(content)
    assert event['source']=='video_agent_frames';assert event['debug_saved']
    assert len(event['previewSourceSha256'])==64
    assert 'SECRET' not in content;assert 'bytes' not in content

def test_handoff_event_logs_counts_not_image_payload(tmp_path):
    import preview_vision as mod
    mod.record_vision_event(tmp_path,'BV1234567890','frames_ready',source='mcp_image_blocks',ok=True,
                            payload_metrics={'image_payload_count':2,'image_payload_bytes':123,'frames':b'SECRET'},
                            mcp_source_sha256='a'*64)
    content=next((tmp_path/'vision-events').glob('*.jsonl')).read_text('utf8')
    event=json.loads(content)
    assert event['image_payload_count']==2 and event['image_payload_bytes']==123
    assert event['mcpSourceSha256']=='a'*64 and 'SECRET' not in content

def test_preview_failure_is_logged(tmp_path,monkeypatch):
    root=Path(__file__).resolve().parents[1]
    spec=importlib.util.spec_from_file_location('vp_events2',root/'lib'/'preview_vision.py')
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
    monkeypatch.setattr(mod,'_analyze_preview_core',lambda *a,**k:{'ok':False,'error':'B站视频/快照接口返回 HTTP 403'})
    mod.analyze_preview('BV1234567890',tmp_path,prefetch_only=True)
    event=json.loads(next((tmp_path/'vision-events').glob('*.jsonl')).read_text('utf8'))
    assert event['status']=='preview_failed';assert '403' in event['error']

def test_real_preview_failure_codes_are_stage_specific_and_redacted(tmp_path,monkeypatch):
    import preview_vision as mod
    from urllib.error import HTTPError
    BV='BV1234567890'
    monkeypatch.setenv('BILI_VISION_DIAG_ENABLED','1')
    cases=[('https://attacker.example/private.jpg?token=SECRET','preview_address_rejected','sprite-address'),
           ('https://i0.hdslb.com/bfs/videoshot/x.jpg?token=SECRET','preview_decode_failed','sprite-decode')]
    for url,code,stage in cases:
        monkeypatch.setattr(mod,'_json_api',lambda u:{'bvid':BV,'cid':7} if '/view?' in u else
                           {'image':[url],'img_x_len':1,'img_y_len':1,'index':[0,1]})
        monkeypatch.setattr(mod,'_safe_api_get',lambda *a,**kw:b'not an image SECRET')
        result=mod.analyze_preview(BV,tmp_path,return_frames=True,max_frames=1)
        assert result['status']==code and result['previewFailureStage']==stage
    content=next((tmp_path/'vision-events').glob('*.jsonl')).read_text('utf8')
    assert 'SECRET' not in content and 'attacker.example' not in content
    events=[json.loads(x) for x in content.splitlines()]
    assert [x['status'] for x in events]==[x[1] for x in cases]
    assert all(len(x['previewHostHash'])==16 for x in events)


def test_adaptive_dns_failure_is_recorded_in_exportable_vision_events(tmp_path,monkeypatch):
    import adaptive_video as av
    import preview_vision as mod
    import socket
    BV='BV1234567890'
    monkeypatch.setenv('BILI_VISION_DIAG_ENABLED','1')
    monkeypatch.setattr(av.socket,'getaddrinfo',lambda *a,**kw:[
        (socket.AF_INET,socket.SOCK_STREAM,6,'',('198.18.0.1',443))])
    def fail(*args,**kwargs):
        av._public_cdn_addresses('cdn.example.net',443)
    monkeypatch.setattr(av,'acquire_adaptive_frames',fail)
    result=mod.analyze_perception(BV,tmp_path,perception_source='adaptive',return_frames=True)
    assert not result['ok'] and result['status']=='video_source_ip_rejected'
    content=next((tmp_path/'vision-events').glob('*.jsonl')).read_text('utf8')
    event=json.loads(content)
    assert event['source']=='adaptive_result' and event['sourceAttempts'][0]['accepted']==0
    assert '198.18.0.1' not in content and 'cdn.example.net' not in content
