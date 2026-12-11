#!/usr/bin/env python3
"""Reconstruct only the exact canonical server receipt after root supplies bounded observed fields.
No network, server, Docker, build, source or environment actions. Refuses byte/hash mismatch.
"""
from pathlib import Path
import argparse,ast,base64,gzip,hashlib,json,re,sys
O=Path(__file__).resolve().parent
SCRIPT_SHA='65d5296d2b30f67a497d49429523b684a0bb3c7881ea2438e984dd7922d2f3b0'
AFTER_MANIFEST='6ee23294500e8c7004e57fbdee1c1e6000db2c4c6aa6e478d168e728d2ee1436'
AFTER_IMAGE='sha256:f97219c9440c9539e1bd5017ce15125902af85a85512a403fcfc9a143f042497'
def sha(raw):return hashlib.sha256(raw).hexdigest()
def canonical(value):return json.dumps(value,sort_keys=True,separators=(',',':')).encode()
def require(ok,message):
 if not ok:raise RuntimeError(message)
def hex_sha(value):return isinstance(value,str) and re.fullmatch('[0-9a-f]{64}',value) is not None
def payload():
 raw=(O/'deploy-customer-tool-presentation.py').read_bytes();require(sha(raw)==SCRIPT_SHA,'Approved installer differs')
 statement=next(n for n in ast.parse(raw).body if isinstance(n,ast.Assign) and any(isinstance(x,ast.Name) and x.id=='P' for x in n.targets))
 p=json.loads(gzip.decompress(base64.b64decode(ast.literal_eval(statement.value.args[0].args[0].args[0]))))
 require(p['rootReview']=='approved' and p['payloadSha256']=='05da0b696878113db04f4bbdf31c9d633530b4b4384498076787a351898c8dcb','Approved payload differs')
 require(sha(canonical({k:v for k,v in p.items() if k!='payloadSha256'}))==p['payloadSha256'],'Payload self-hash differs')
 return p
def compiled_proof(chunk_count):
 require(type(chunk_count) is int and chunk_count>0,'Observed relevantChunks count required')
 return {'status':'compiled_web_and_homepage_verified','compiledAvailability':True,'relevantChunks':chunk_count,'compiledTemplatePickerOptIn':True,'compiledSignupHookCases':5,'whatsappSignupPreparedDespiteLegacyFalseFlag':True,'compiledExtraNumberSynchronousPopup':True,'compiledCancelDoesNotSave':True,'controlledDependenciesOnly':True,'actualMetaAcceptance':False,'homepageWhatsAppFirst':True,'featureCatalogVerified':True,'channelsIndependentToolsPreserved':True,'metaOnlyPublicDetailsNotFound':2,'directoryAndSitemapVerified':True,'mobilePreviewDownloadVerified':True,'androidPreviewVersion':'0.2.8','physicalPushVerified':False,'publicWorkflowsPaused':2,'networkIsolationRequired':True,'compiledApprovedTemplateContrast':True,'compiledApprovedTemplateContrastModules':1,'compiledApprovedTemplateLightColor':True,'compiledApprovedTemplateDarkColor':True,'compiledCustomerToolPolicy':True,'compiledCustomerToolPublicRead':True,'compiledCustomerToolHookCases':6,'compiledCustomerToolDefaultHidden':True,'compiledCustomerToolEditorPresent':True,'compiledCustomerToolScopedCss':True,'controlledCustomerToolCmsWrites':False}
def reconstruct(observed,p=None):
 p=payload() if p is None else p
 require(set(observed)=={'snapshotSha256','sourceManifestAfterSha256','web','compiledProof','serverReceiptSha256','serverReceiptBytes'},'Unexpected or missing observed fields')
 require(hex_sha(observed['snapshotSha256']) and hex_sha(observed['serverReceiptSha256']),'Observed hash invalid')
 require(observed['sourceManifestAfterSha256']==AFTER_MANIFEST,'Observed after manifest differs')
 web=observed['web'];require(isinstance(web,dict) and set(web)=={'id','image','startedAt','status','configSha256'},'Full observed web identity required')
 require(web['image']==AFTER_IMAGE and hex_sha(web['image'].removeprefix('sha256:')) and web['status']=='running','Observed web image/status differs')
 require(hex_sha(web['id']) and hex_sha(web['configSha256']) and isinstance(web['startedAt'],str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T[^\s]+Z',web['startedAt']) is not None,'Observed web identity invalid')
 proof=observed['compiledProof'];require(isinstance(proof,dict) and proof==compiled_proof(proof.get('relevantChunks')),'Observed compiled proof differs from reviewed harness')
 require(type(observed['serverReceiptBytes']) is int and 0<observed['serverReceiptBytes']<262144,'Observed receipt byte length invalid')
 receipt={'status':'deployed','payloadSha256':p['payloadSha256'],'snapshotSha256':observed['snapshotSha256'],'web':web,'unchangedApi':p['baseline']['containers']['api'],'unchangedWorker':p['baseline']['containers']['worker'],'unchangedCaddy':p['baseline']['containers']['caddy'],'apiWorkerCaddyApksPreserved':True,'unrelatedEnvironmentPreserved':True,'environmentBeforeSha256':p['baseline']['environment']['sha256'],'environmentAfterSha256':p['baseline']['environment']['sha256'],'allowedEnvironmentChanges':p['flags'],'sourceManifestAfterSha256':AFTER_MANIFEST,'selectedFiles':{r['path']:r['after'] for r in p['files']},'compiledProof':proof}
 raw=canonical(receipt)
 require(len(raw)==observed['serverReceiptBytes'],'Reconstructed receipt byte length differs; no output written')
 require(sha(raw)==observed['serverReceiptSha256'],'Reconstructed receipt SHA differs; no output written')
 return raw
def main():
 a=argparse.ArgumentParser(description=__doc__);a.add_argument('--observations',type=Path,required=True);args=a.parse_args()
 observed=json.loads(args.observations.read_bytes());raw=reconstruct(observed);target=O/'deployment-result.json'
 if target.exists():require(target.read_bytes()==raw,'Existing deployment receipt differs; no overwrite')
 else:
  with target.open('xb') as stream:stream.write(raw)
 print(json.dumps({'status':'exact_server_receipt_reconstructed','sha256':sha(raw),'bytes':len(raw),'path':str(target),'networkOrServerActions':False},sort_keys=True))
if __name__=='__main__':
 try:main()
 except Exception as e:print(json.dumps({'failed':True,'reason':str(e)}),file=sys.stderr);sys.exit(1)
