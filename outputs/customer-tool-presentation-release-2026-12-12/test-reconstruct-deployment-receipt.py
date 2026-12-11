#!/usr/bin/env python3
"""Local synthetic observations only; compare against the actual frozen installer receipt expression."""
from pathlib import Path
import ast,copy,hashlib,json,runpy
O=Path(__file__).resolve().parent
n=runpy.run_path(str(O/'reconstruct-deployment-receipt.py'),run_name='local_test');p=n['payload']();checks=[]
web={'id':'1'*64,'image':n['AFTER_IMAGE'],'startedAt':'2026-12-12T01:02:03.000000000Z','status':'running','configSha256':'2'*64}
proof=n['compiled_proof'](17);snapshot='3'*64
# Read the actual immutable receipt dict expression without importing/running the installer.
tree=ast.parse((O/'deploy-customer-tool-presentation.py').read_bytes())
node=next(x for x in ast.walk(tree) if isinstance(x,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='receipt' for t in x.targets) and isinstance(x.value,ast.Dict) and any(isinstance(k,ast.Constant) and k.value=='compiledProof' for k in x.value.keys))
def fake_regular(path):return Path(path).name.encode()
def fake_sha(raw):
 return {b'snapshot.json':snapshot,b'.env.production':p['baseline']['environment']['sha256'],b'.nexaflow-reviewed-source.json':n['AFTER_MANIFEST']}[raw]
# The environment filename is fixed in the frozen installer; derive it without executing any code.
env_assignment=next(x for x in tree.body if isinstance(x,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='E' for t in x.targets))
# Receipt only passes E to regular; choose explicit sentinel so this test does not open an environment file.
E=Path('.env.production');M=Path('.nexaflow-reviewed-source.json');D=Path('/disposable-not-accessed')
identity=lambda service:web if service=='web' else p['baseline']['containers'][service]
expected=eval(compile(ast.Expression(node.value),'<frozen-receipt-expression>','eval'),{'P':p,'sha':fake_sha,'regular':fake_regular,'D':D,'E':E,'M':M,'identity':identity,'FLAGS':p['flags'],'proof':proof})
raw=n['canonical'](expected)
obs={'snapshotSha256':snapshot,'sourceManifestAfterSha256':n['AFTER_MANIFEST'],'web':web,'compiledProof':proof,'serverReceiptSha256':n['sha'](raw),'serverReceiptBytes':len(raw)}
assert n['reconstruct'](obs,p)==raw;checks.append('exact byte reconstruction matches frozen production receipt AST expression')
def reject(change,contains):
 altered=copy.deepcopy(obs);change(altered)
 try:n['reconstruct'](altered,p)
 except RuntimeError as exc:assert contains in str(exc),str(exc)
 else:raise AssertionError('Expected refusal')
reject(lambda d:d.update(serverReceiptSha256='0'*64),'SHA differs');checks.append('original server SHA mismatch refused')
reject(lambda d:d.update(serverReceiptBytes=len(raw)+1),'byte length differs');checks.append('original server byte length mismatch refused')
reject(lambda d:d.update(sourceManifestAfterSha256='0'*64),'after manifest differs');checks.append('foreign after manifest refused')
reject(lambda d:d['web'].update(image='sha256:'+'0'*64),'image/status differs');checks.append('foreign web image refused')
reject(lambda d:d['compiledProof'].update(physicalPushVerified=True),'compiled proof differs');checks.append('overclaimed compiled proof refused')
reject(lambda d:d.update(secret='unrequested'),'Unexpected or missing');checks.append('unknown fields refused')
reject(lambda d:d['web'].pop('configSha256'),'Full observed web identity');checks.append('incomplete web identity refused')
result={'status':'PASS','count':len(checks),'checks':checks,'observationsSynthetic':True,'productionReceiptCreated':False,'serverOrBrowserCalls':False,'frozenInputsChanged':False}
(O/'receipt-reconstruction-test-results.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
