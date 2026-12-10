"""Local-only deterministic single-source successor packer; no Docker/SSH/install."""
import ast,base64,gzip,hashlib,json,posixpath,difflib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];OUT=Path(__file__).resolve().parent
sha=lambda b:hashlib.sha256(b).hexdigest();canonical=lambda o:json.dumps(o,sort_keys=True,separators=(',',':')).encode()
TARGET='apps/api/src/services/campaign.service.ts';BEFORE='58ba22910704266dd042e86854d0cebfa5b8c7b1560f154433002907fde259e8';AFTER='6ec8dbc6a059259fe42d9fb0a31a485721186f4cd5f1bb6afc612800ac742404'
CUSTOMER='769874b79c80f9f2d50b1d3551a2a4cdbdefc14bd1cfe84ad839ab80a0b70ce7';INSTALLER='f33fc33ff5765ad8df4ff828f13a66e9c0cfc60914567cd108f3383da529ef85'
raw=(ROOT/'outputs/customer-bug-deploy-2026-12-11/deploy-customer-bugs.py').read_bytes();assert sha(raw)==INSTALLER
assignment=next(n for n in ast.parse(raw).body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name)and t.id=='P'for t in n.targets))
customer=json.loads(gzip.decompress(base64.b64decode(ast.literal_eval(assignment.value.args[0].args[0].args[0]))));assert customer['payloadSha256']==CUSTOMER==sha(canonical({k:v for k,v in customer.items()if k!='payloadSha256'}))
observed=json.loads((OUT/'predecessor-read.json').read_text());documents={}
for key in ['receipt','baseline','manifest']:
 data=(OUT/('customer-'+key+'.json')).read_bytes();assert sha(data)==observed['documents'][key]['sha256'];documents[key]=json.loads(data)
receipt=documents['receipt'];baseline=documents['baseline'];manifest=documents['manifest']
assert receipt['status']=='deployed' and receipt['payloadSha256']==CUSTOMER and receipt['baselineSha256']==observed['documents']['baseline']['sha256']
assert receipt['files']=={r['path']:r['after']for r in customer['files']}
assert all(receipt[k]is True for k in ['workerUnchanged','caddyUnchanged','environmentUnchanged','apkUnchanged'])
assert all({k:v for k,v in observed['containers'][s].items()if k!='status'}==receipt[f]for s,f in [('api','api'),('web','web'),('worker','unchangedWorker'),('caddy','unchangedCaddy')])
assert observed['contracts']==baseline['contracts'] and observed['localTags']==baseline['localTags'] and observed['env']['sha256']==baseline['environmentSha256']
assert observed['apks']==baseline['apks'] and observed['activeCaddyConfigSha256']==baseline['activeCaddyConfigSha256']
assert observed['campaign']['sha256']==BEFORE and 'campaignDispatchAccessPatch'not in manifest
assert manifest['files'][TARGET]['sha256']==BEFORE
assert manifest['customerBugBatchPatch']['payloadSha256']==CUSTOMER and manifest['androidPreview027Publication']==receipt['androidPublication']
context={**customer['dependencies'],**receipt['files']};assert context.pop(TARGET)==BEFORE
assert context['deploy/vps/Caddyfile']==observed['caddySource']['sha256']=='9190c625216205fa682a76c08697f388e4621065ee08427f269046481a2c7d00'
source=(ROOT/TARGET).read_bytes();before=(ROOT/'outputs/campaign-dispatch-access-2026-12-10/before'/TARGET).read_bytes();assert sha(source)==AFTER and sha(before)==BEFORE
review_raw=(ROOT/'outputs/own-workspace-audit-2026-12-10/root-campaign-review.json').read_bytes();review=json.loads(review_raw);assert review['status']=='APPROVED_LOCAL_PATCH_NOT_DEPLOYED'and review['validated_source_sha256'][TARGET]==AFTER
import re
imports=[]
for ref in re.findall(r'(?:from\s*|import\s*\(\s*)["\x27](\.[^"\x27]+)["\x27]',source.decode()):
 path=posixpath.normpath(posixpath.join(posixpath.dirname(TARGET),ref));resolved=next((x for x in [path,path+'.ts',path+'/index.ts']if x in context),None);assert resolved,ref;imports.append(resolved)
api_before=customer['apiAfterProofFiles'];worker_before=customer['workerProofFiles'];assert len(api_before)==18 and len(worker_before)==9 and api_before[TARGET]==worker_before[TARGET]==BEFORE
proof={**api_before,TARGET:AFTER};all_context={**context,TARGET:AFTER}
private_root='/root/nexaflow-migration/customer-bugs-20261211/'
receipt_hashes={**customer['receiptHashes'],private_root+'result.json':observed['documents']['receipt']['sha256'],private_root+'baseline.json':observed['documents']['baseline']['sha256']}
P={'baseCommit':customer['base'],'files':[{'path':TARGET,'beforeSha256':BEFORE,'afterSha256':AFTER,'bytes':len(source),'content':source.decode()}],'dependencies':dict(sorted(context.items())),
 'runtimeProofFiles':proof,'beforeRuntimeProofFiles':{'api':api_before,'worker':worker_before},'priorReceipt':receipt,'priorInstallerSha256':INSTALLER,'receiptHashes':receipt_hashes,'manifestBeforeSha256':observed['documents']['manifest']['sha256'],
 'sourceBeforeStates':{TARGET:{k:v for k,v in observed['campaign'].items()if k!='bytes'}},'manifestBeforeState':{k:v for k,v in observed['documents']['manifest'].items()if k not in ['bytes','contentBase64']},
 'baseline':{'containers':observed['containers'],'contracts':observed['contracts'],'env':{k:v for k,v in observed['env'].items()if k!='bytes'},'localTags':observed['localTags'],'activeCaddyConfigSha256':observed['activeCaddyConfigSha256'],'apks':observed['apks']},
 'sourceReviewSha256':sha(review_raw),'buildContextSha256':sha(canonical(all_context)),'apiSourceSha256':sha(canonical(proof))}
P['payloadSha256']=sha(canonical(P));packed=gzip.compress(canonical(P),mtime=0)
(OUT/'payload.json.gz').write_bytes(packed)
template=(OUT/'installer.pyfrag').read_bytes();ast.parse(template)
script=b'#!/usr/bin/env python3\n# Local successor candidate; not executed.\nimport base64,gzip,json\nPAYLOAD=json.loads(gzip.decompress(base64.b64decode('+repr(base64.b64encode(packed).decode()).encode()+b')))\n'+template
ast.parse(script);(OUT/'deploy-campaign-successor.py').write_bytes(script)
patch=''.join(difflib.unified_diff(before.decode().splitlines(True),source.decode().splitlines(True),fromfile='a/'+TARGET,tofile='b/'+TARGET));(OUT/'runtime.patch').write_text(patch)
inspection={k:([{kk:vv for kk,vv in row.items()if kk!='content'}for row in v]if k=='files'else v)for k,v in P.items()};inspection['directRelativeImportsVerified']=len(imports);(OUT/'payload-review.json').write_text(json.dumps(inspection,indent=2)+'\n')
report={'status':'LOCAL_CANDIDATE_PENDING_INDEPENDENT_ROOT_REVIEW','payloadSha256':P['payloadSha256'],'installerSha256':sha(script),'installerBytes':len(script),'templateSha256':sha(template),'builderSha256':sha(Path(__file__).read_bytes()),'priorPayloadSha256':CUSTOMER,'manifestBeforeSha256':P['manifestBeforeSha256'],'source':{'before':BEFORE,'after':AFTER},'runtimeCount':1,'dependencies':len(context),'apiBeforeProofFiles':len(api_before),'workerBeforeProofFiles':len(worker_before),'candidateProofFiles':len(proof),'sourceReviewSha256':sha(review_raw),'buildContextSha256':P['buildContextSha256'],'apiSourceSha256':P['apiSourceSha256'],'sourcePatchSha256':sha(patch.encode()),'buildServices':['api'],'updatedServices':['api','worker'],'preservedServices':['web','caddy'],'schemaChanges':False,'environmentChanges':False,'productionExecuted':False,'providerCalls':False,'rootReviewRequiredForExecution':True}
(OUT/'deployment-package.json').write_text(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
