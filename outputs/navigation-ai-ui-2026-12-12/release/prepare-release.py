#!/usr/bin/env python3
"""Prepare an exact UI-only successor; never SSH, build, install or deploy."""
from pathlib import Path
import ast,base64,copy,difflib,gzip,hashlib,json,sys
O=Path(__file__).resolve().parent
R=O.parents[2]
OUTPUTS=O.parents[1]
AUTH=OUTPUTS/'auth-whatsapp-first-preview-release-2026-12-12'
sha=lambda raw:hashlib.sha256(raw).hexdigest()
canonical=lambda v:json.dumps(v,sort_keys=True,separators=(',',':')).encode()
FLAGS={'NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED':'false','NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED':'false','NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED':'false'}
EXISTING={
'apps/web/src/components/WhatsAppInbox.tsx':OUTPUTS/'inbox-live-badge-2026-12-12/before-source.tsx',
'apps/web/app/templates/TemplateCategoryBadge.tsx':OUTPUTS/'template-category-contrast-2026-12-12/before-TemplateCategoryBadge.tsx',
'apps/web/app/flows/[id]/edit/page.tsx':OUTPUTS/'flow-editor-compact-2026-12-12/before/apps/web/app/flows/[id]/edit/page.tsx',
'apps/web/src/components/FlowChannelBindings.tsx':OUTPUTS/'flow-editor-compact-2026-12-12/before/apps/web/src/components/FlowChannelBindings.tsx',
'apps/web/src/components/FlowEditor.tsx':OUTPUTS/'flow-editor-compact-2026-12-12/before/apps/web/src/components/FlowEditor.tsx',
'apps/web/src/components/AppShell.tsx':O.parent/'before/apps/web/src/components/AppShell.tsx',
'apps/web/src/components/AiCommandBar.tsx':O.parent/'before/apps/web/src/components/AiCommandBar.tsx',
}
NEW={'apps/web/src/components/NavigationPendingIcon.tsx','apps/web/app/loading.tsx'}
EXPECTED=set(EXISTING)|NEW

def require(ok,msg):
 if not ok:raise RuntimeError(msg)

def read_auth():
 script=(AUTH/'deploy-auth-whatsapp-first-preview.py').read_bytes()
 require(sha(script)=='cfa6a270bc068efb57aee65c8f19c6a5b29895cde332bc27bda9f0abe786e8e1','Exact approved Auth predecessor installer required')
 rows=[n for n in ast.parse(script).body if isinstance(n,ast.Assign)and any(isinstance(t,ast.Name)and t.id=='P'for t in n.targets)]
 require(len(rows)==1,'Single predecessor payload required')
 v=json.loads(gzip.decompress(base64.b64decode(ast.literal_eval(rows[0].value.args[0].args[0].args[0]))))
 require(v['rootReview']=='approved'and sha(canonical({k:x for k,x in v.items()if k!='payloadSha256'}))==v['payloadSha256'],'Approved predecessor payload identity mismatch')
 return v

def baseline(auth,obs):
 require(obs['status']=='root_observed_readonly_reconciliation','Fresh root-observed source reconciliation required')
 require(obs['release']==auth['baseline']['release']and obs['rootUid']==0,'Observed root/release mismatch')
 require(obs['webMatchesReceipt']and all(obs['preservedServicesMatchReceipt'].values()),'Actual protected service/receipt mismatch')
 require(obs['authReceipt']['status']=='deployed'and obs['authReceipt']['payloadSha256']==auth['payloadSha256'],'Observed Auth predecessor mismatch')
 require(set(obs['selectedSources'])==set(EXISTING),'Exact observed selected-source metadata required')
 require(set(obs['newFilesAbsent'])==NEW and all(obs['newFilesAbsent'].values()),'New UI files must be absent')
 b=copy.deepcopy(auth['baseline'])
 for row in auth['files']:
  for key in ['manifestFiles','buildInputs']:
   require(b[key].get(row['path'])==row['before'],'Recorded Auth preimage mismatch')
   b[key][row['path']]=row['after']
 b['containers']['web']=obs['web']
 b['sourceManifestSha256']=obs['manifest']['sha256']
 b['manifestState']={k:obs['manifest'][k]for k in ['sha256','mode','uid','gid']}
 require(obs['manifest']['files']==len(b['manifestFiles']),'Current manifest member count mismatch')
 require(obs['environment']==b['environment'],'Actual environment hash/metadata mismatch')
 receiptPath='/root/nexaflow-migration/auth-whatsapp-first-preview-20261212/result.json'
 ar=obs['authReceipt'];require(len(ar['sha256'])==64 and ar['bytes']>1000,'Actual Auth receipt fingerprint required')
 b['receipts'][receiptPath]={'sha256':ar['sha256'],'status':'deployed','payloadSha256':auth['payloadSha256']}
 b['webPredecessor']={'receiptPath':receiptPath,'receiptSha256':ar['sha256'],'payloadSha256':auth['payloadSha256']}
 b['authWhatsappFirstPreviewPredecessor']={'payloadSha256':auth['payloadSha256'],'reviewedPatchSha256':auth['reviewedPatchSha256'],'flags':auth['flags'],'files':{r['path']:r['after']for r in auth['files']}}
 b['selectedSources']={}
 for name in EXISTING:
  row=obs['selectedSources'][name]
  require(row['matchesManifest']is True,'Actual selected file does not match current manifest')
  before=EXISTING[name].read_bytes()
  require(sha(before)==b['manifestFiles'][name]==b['buildInputs'][name],'Task-entry source does not match recorded production: '+name)
  b['selectedSources'][name]={'sha256':sha(before),**{k:row[k]for k in ['mode','uid','gid']}}
 for name in NEW:
  require(name not in b['manifestFiles']and name not in b['buildInputs'],'New source exists in production baseline')
  b['selectedSources'][name]={'sha256':None,'mode':None,'uid':None,'gid':None}
 for name,row in obs['parents'].items():
  require(name in ['apps/web/app','apps/web/src/components'],'Unexpected new-source parent')
  if name in b['newSourceParents']:require(b['newSourceParents'][name]==row,'Existing guarded parent metadata mismatch')
  b['newSourceParents'][name]=row
 b['buildInputsSha256']=sha(canonical(b['buildInputs']))
 b['status']='reconciled_from_exact_auth_installer_and_root_observed_current_receipt_hash_metadata_pending_full_preflight'
 b['freshServerPreflightExecuted']=False
 b['reconciliationEvidence']='Exact approved Auth installer decoded as data; Auth postimage applied. Root authenticated-console observation pins current manifest, Auth receipt fingerprint, web identity, unchanged service receipts, source metadata and environment hash. Full inventory/service/protected-receipt/Caddy/APK checks remain mandatory in actual --preflight.'
 return b

def main():
 candidate=sys.argv[1:]==['--candidate'];require(sys.argv[1:]in[[],['--candidate']],'Unsupported preparation mode')
 obsraw=(O/'server-observation.json').read_bytes();obs=json.loads(obsraw)
 auth=read_auth();b=baseline(auth,obs)
 (O/'recorded-production-baseline.json').write_text(json.dumps(b,indent=2)+'\n')
 files=[];patches=[];proof={}
 for name in sorted(EXPECTED):
  before=EXISTING[name].read_bytes()if name in EXISTING else b''
  after=(R/name).read_bytes();beforeHash=sha(before)if name in EXISTING else None
  require(before!=after,'No-op selected source: '+name)
  for folder,raw in [('before',before),('after',after)]:
   if folder=='before'and name in NEW:continue
   p=O/folder/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(raw)
  patches.append(''.join(difflib.unified_diff(before.decode().splitlines(True),after.decode().splitlines(True),fromfile='a/'+name if name in EXISTING else '/dev/null',tofile='b/'+name)))
  proof[name]={'beforeSha256':beforeHash,'afterSha256':sha(after),'newFile':name in NEW}
  files.append({'path':name,'before':beforeHash,'after':sha(after),'content':after.decode()})
 patch=''.join(patches).encode();(O/'source-only.patch').write_bytes(patch)
 proofraw=(json.dumps({'runtimeFiles':len(files),'sourceOnly':True,'files':proof,'rootObservedBaseline':sha(obsraw),'productionExecutedByPreparer':False},indent=2)+'\n').encode();(O/'runtime-source-manifest.json').write_bytes(proofraw)
 harness=(AUTH/'compiled-web-proof.cjs').read_bytes();(O/'compiled-web-proof.cjs').write_bytes(harness)
 template=(O/'installer.pyfrag').read_text()
 inputs={'serverObservationSha256':sha(obsraw),'predecessorInstallerSha256':sha((AUTH/'deploy-auth-whatsapp-first-preview.py').read_bytes()),'recordedBaselineSha256':sha(canonical(b)),'sourceProofSha256':sha(proofraw),'reviewedPatchSha256':sha(patch),'installerTemplateSha256':sha(template.encode()),'compiledProofSha256':sha(harness),'packagerSha256':sha(Path(__file__).read_bytes())}
 for path in ['verification.json','independent-ui-batch-review.json','route-verification.json','ai-verification.json']:
  p=O.parent/path
  if p.exists():inputs[path+'Sha256']=sha(p.read_bytes())
 tests=O/'check-installer-guards.py'
 if tests.exists():inputs['guardTestsSha256']=sha(tests.read_bytes())
 results=O/'guard-test-results.json'
 if results.exists():
  guard=json.loads(results.read_bytes());require(guard.get('status')=='all_mocked_release_guards_passed'and guard.get('noDockerSshProviderOrProductionExecution')is True,'Guard result must be actual local disposable success')
  inputs['guardResultsSha256']=sha(results.read_bytes())
 proposal={'status':'pending','inputs':inputs,'runtimeFiles':len(files),'scope':'Nine scoped web UI sources only; preserve exact Auth predecessor, API, worker, Caddy, environment, three public flags, downloads and unrelated source. Actual preflight, isolated compiled proof, rollback and live UI acceptance required.'};(O/'review-proposal.json').write_text(json.dumps(proposal,indent=2)+'\n')
 review='pending'
 if not candidate:
  approved=json.loads((O/'release-review.json').read_bytes());require(approved.get('status')=='approved'and approved.get('inputs')==inputs,'Root must approve exact final inputs')
  require('guardTestsSha256'in inputs and 'guardResultsSha256'in inputs,'Actual guard tests and passing result required');review='approved'
 context={**b['manifestFiles'],**b['buildInputs'],**{r['path']:r['after']for r in files}}
 p={'base':Path(b['release']).name,'rootReview':review,'reviewedPatchSha256':sha(patch),'sourceProofSha256':sha(proofraw),'inputs':inputs,'flags':FLAGS,'baseline':b,'files':files,'selectedSourceSha256':sha(canonical({r['path']:r['after']for r in files})),'buildContextSha256':sha(canonical(context)),'compiledProofSource':harness.decode(),'compiledProofSha256':sha(harness)}
 p['payloadSha256']=sha(canonical(p));raw=gzip.compress(canonical(p),mtime=0);(O/'payload.json.gz').write_bytes(raw)
 replacements={'__SOURCE_HASHES__':repr({r['path']:(r['before'],r['after'])for r in files}),'__PATCH_SHA__':sha(patch),'__EXPECTED_MANIFEST_SHA__':b['sourceManifestSha256'],'__EXPECTED_WEB_IMAGE__':b['containers']['web']['image'],'__EXPECTED_API_IMAGE__':b['containers']['api']['image'],'__EXPECTED_API_RECEIPT_SHA__':b['apiPredecessor']['receiptSha256'],'__EXPECTED_WEB_RECEIPT_SHA__':b['webPredecessor']['receiptSha256'],'__EXPECTED_RUNTIME_COUNT__':str(len(files))}
 for old,new in replacements.items():require(template.count(old)==1,'Single template placeholder required: '+old);template=template.replace(old,new)
 prefix='#!/usr/bin/env python3\nimport base64,gzip,json\nP=json.loads(gzip.decompress(base64.b64decode('+repr(base64.b64encode(raw).decode())+')))\n'
 script=(prefix+template).encode();ast.parse(script);target=O/'deploy-navigation-ai-ui.py';target.write_bytes(script);target.chmod(0o600)
 compressed=gzip.compress(script,mtime=0);(O/'deploy-navigation-ai-ui.py.gz').write_bytes(compressed)
 result={'status':'candidate_pending_independent_and_root_review'if candidate else'reviewed_ready_for_console_preflight','installerSha256':sha(script),'installerBytes':len(script),'compressedInstallerSha256':sha(compressed),'compressedInstallerBytes':len(compressed),'payloadSha256':p['payloadSha256'],'runtimeFiles':len(files),'inputs':inputs,'freshServerPreflightExecuted':False,'productionExecuted':False,'credentialsIncluded':False}
 (O/'package-manifest.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result,indent=2))
if __name__=='__main__':main()
