"""Execute the production async function offline; no Bilibili SDK/network required."""
import ast, importlib.util, json, re, unittest
from pathlib import Path
from types import SimpleNamespace
ROOT=Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'

def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

def production_function(name,env):
    tree=ast.parse((ROOT/'mcp_server.py').read_text(encoding='utf-8'))
    fn=next(n for n in tree.body if isinstance(n,ast.AsyncFunctionDef) and n.name==name)
    decorators=ast.unparse(ast.Module(body=[fn],type_ignores=[]));fn.decorator_list=[]
    exec(compile(ast.Module(body=[fn],type_ignores=[]),str(ROOT/'mcp_server.py'),'exec'),env)
    return env[name],decorators

class PublicAuthorDynamics(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.rows=[];self.calls=[];self.blocked=False
        class Anonymous: pass
        self.credential=Anonymous
        def user_factory(**kwargs):
            self.calls.append(kwargs)
            async def read(): return {'items':self.rows,'has_more':True,'offset':'private-cursor-fixture'}
            return SimpleNamespace(get_dynamics_new=read)
        self.run_read,self.source=production_function('bili_user_dynamics',dict(json=json,re=re,user=SimpleNamespace(User=user_factory),Credential=Anonymous,_guard=lambda _: '{"ok":false}' if self.blocked else '',public_metadata_failure=load('life_metadata_diagnostics').public_metadata_failure))
    def row(self,i,uid=123):
        return {'id_str':str(1234567890123456700+i),'type':'DYNAMIC_TYPE_WORD','modules':{'module_author':{'mid':uid},'module_dynamic':{'desc':{'text':'公开内容'},'major':None}},'private':'not projected'}
    async def test_exact_author_anonymous_credential_and_bounds(self):
        self.rows=[self.row(i) for i in range(12)]
        r=json.loads(await self.run_read(123));self.assertTrue(r['ok']);self.assertEqual(r['count'],8);self.assertEqual(r['sourceCount'],12);self.assertIs(r['hasMore'],True);self.assertIs(r['hasOffset'],True);self.assertNotIn('private-cursor-fixture',json.dumps(r));self.assertEqual(r['dynamics'][0]['dynamicId'],'1234567890123456700');self.assertNotIn('private',r['dynamics'][0]);self.assertIsInstance(self.calls[0]['credential'],self.credential);self.assertEqual(self.calls[0]['uid'],123);self.assertIn("@_gate_read('bili_user_dynamics')",self.source)
    async def test_mismatch_duplicate_and_invalid_or_paused_no_read(self):
        self.rows=[self.row(1,124)];self.assertFalse(json.loads(await self.run_read(123))['ok'])
        self.rows=[self.row(1),self.row(1)];self.assertFalse(json.loads(await self.run_read(123))['ok'])
        count=len(self.calls);self.assertFalse(json.loads(await self.run_read(9007199254740992))['ok']);self.blocked=True;self.assertFalse(json.loads(await self.run_read(123))['ok']);self.assertEqual(len(self.calls),count)
    async def test_new_opus_text_and_empty_diagnostic(self):
        row=self.row(1);row['modules']['module_dynamic']={'desc':None,'major':{'opus':{'summary':{'text':'新版公开正文'},'title':'图文标题'}}}
        self.rows=[row];r=json.loads(await self.run_read(123));self.assertEqual(r['dynamics'][0]['text'],'新版公开正文');self.assertEqual(r['dynamics'][0]['title'],'图文标题');self.assertEqual(r['visibility'],'anonymous-public')
        self.rows=[];r=json.loads(await self.run_read(123));self.assertTrue(r['ok']);self.assertEqual(r['status'],'empty-unverified');self.assertEqual(r['dynamics'],[]);self.assertEqual(len(self.calls),2)
    def test_cross_language_reservation_identity(self):
        gate=load('read_action_gate');self.assertEqual(gate.read_action('bili_user_dynamics',{'uid':123}),('bili_user_dynamics','123'))
        with self.assertRaises(ValueError):gate.read_action('bili_user_dynamics',{'uid':9007199254740992})

if __name__=='__main__':unittest.main()
