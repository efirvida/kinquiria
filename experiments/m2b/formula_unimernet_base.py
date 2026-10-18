"""One offline M2b probe (UniMERNet base, M5 front 1). No reference expression, rendering, or retry facility."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import signal
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parent
SETUP = ROOT / 'private/unimernet-setup'
SOURCE = SETUP / 'upstream/UniMERNet-5a2c80d96b1d2dba447ff18d873e5fb73ba03c35'
CROP = ROOT / 'private/equation2.png'
FROZEN = '0acfe9100685245d2b6e7f5405018eaf30d654685183fb3ec643e74fadfef28d'
OUT = ROOT / 'private/unimernet-base-probe'
RESULT = ROOT / 'results/unimernet-base-probe.json'
CAP = 16 * 1024**2
DISK = 6 * 1024**3

# Executed only inside the narrow namespace. All heavy work shares one budget.
CHILD = r'''
import atexit, hashlib, json, os, resource, sys, time
from pathlib import Path
start = time.monotonic()
for key, value in ((resource.RLIMIT_CPU,900),(resource.RLIMIT_AS,8*1024**3),
                   (resource.RLIMIT_FSIZE,16*1024**2),(resource.RLIMIT_CORE,0),
                   (resource.RLIMIT_NPROC,16)):
    resource.setrlimit(key,(value,value))
os.sched_setaffinity(0,{min(os.sched_getaffinity(0))})
def save(name, value):
    with open('/out/'+name,'x') as f:
        json.dump(value,f,indent=2)
atexit.register(lambda: save('usage.json',{'elapsed_seconds':time.monotonic()-start,
                                        'rusage':list(resource.getrusage(resource.RUSAGE_SELF))}))
proof = {'limits': {str(k):list(resource.getrlimit(k)) for k in
         (resource.RLIMIT_CPU,resource.RLIMIT_AS,resource.RLIMIT_FSIZE,resource.RLIMIT_CORE,resource.RLIMIT_NPROC)},
         'affinity':list(os.sched_getaffinity(0)),
         'namespaces':{n:os.readlink('/proc/self/ns/'+n) for n in ('net','pid','mnt','user','ipc','uts')},
         'mountinfo':Path('/proc/self/mountinfo').read_text(),
         'root_entries':sorted(os.listdir('/')), 'python':sys.version}
save('isolation.json',proof)
def deny(event,args):
    if event in ('subprocess.Popen','os.system','os.fork','os.posix_spawn','socket.connect','socket.bind'):
        raise RuntimeError('probe denies process creation and network')
sys.addaudithook(deny)
assert hashlib.sha256(Path('/input.png').read_bytes()).hexdigest()==sys.argv[2]
if sys.argv[1]=='preflight':
    assert not Path('/etc/passwd').exists()
    assert not Path('/upstream/../../reference.json').exists()
    print('narrow namespace and crop verified; no ML imported',flush=True)
    sys.exit(0)
sys.path.insert(0,'/upstream')
print('import torch',flush=True)
import torch
assert torch.version.cuda is None
torch.set_num_threads(1)
torch.set_num_interop_threads(1)
torch.manual_seed(42)
save('versions.json',{'python':sys.version,'torch':torch.__version__,'cuda':torch.version.cuda})
# Restrict both public aliases before official imports; never unsafe fallback.
original_load = torch.load
loads = 0
def safe_load(path,*args,**kwargs):
    global loads
    if loads or str(path)!='/model/pytorch_model.pth' or args:
        raise RuntimeError('only one pinned checkpoint load allowed')
    loads += 1
    save('load-started.json',{'weights_only':True,'map_location':'cpu','path':str(path)})
    return original_load(path,weights_only=True,map_location='cpu')
torch.load = torch.serialization.load = safe_load
def refuse(*args,**kwargs):
    raise RuntimeError('alternate model loader forbidden')
torch.jit.load = torch.hub.load = refuse
print('safe checkpoint load',flush=True)
checkpoint = torch.load('/model/pytorch_model.pth',weights_only=True,map_location='cpu')
state = checkpoint['model'] if 'model' in checkpoint else checkpoint
save('load-complete.json',{'keys':len(state),'weights_only':True,'map_location':'cpu'})
from omegaconf import OmegaConf
from PIL import Image
from unimernet.models.unimernet.unimernet import UniMERModel
from unimernet.processors.formula_processor import FormulaImageEvalProcessor
# Direct official constructor avoids default/base YAML merging and unsafe upstream loader.
cfg = OmegaConf.create({'model_name':'/model','max_seq_len':1536})
print('construct base from pinned config',flush=True)
model = UniMERModel(model_name='/model',model_config=cfg,
                    tokenizer_name='/model',tokenizer_config=OmegaConf.create({'path':'/model'}))
msg = model.load_state_dict(state,strict=True)
save('state-dict.json',{'missing':msg.missing_keys,'unexpected':msg.unexpected_keys,
                      'encoder_depths':list(model.model.config.encoder.depths),
                      'embed_dim':model.model.config.encoder.embed_dim,
                      'decoder_layers':model.model.config.decoder.decoder_layers,
                      'decoder_dim':model.model.config.decoder.d_model,
                      'max_new_tokens':1536,'image_size':[192,672]})
del state, checkpoint
model.eval()
processor = FormulaImageEvalProcessor(image_size=[192,672])
image = processor(Image.open('/input.png').convert('RGB')).unsqueeze(0)
save('generate-started.json',{'shape':list(image.shape),'do_sample':False,'temperature':0.2,'top_p':0.95})
print('generate once',flush=True)
with torch.inference_mode():
    output = model.generate({'image':image})
ids = output['pred_ids'].tolist()
# Raw tokenizer decode is preserved before official ftfy convenience conversion.
raw = model.tokenizer.tokenizer.batch_decode(output['pred_ids'],skip_special_tokens=False)
save('generated.json',{'token_ids':ids,'raw_tokenizer_decode':raw,
                       'official_pred_str':output['pred_str'],'official_pred_tokens':output['pred_tokens']})
with open('/out/raw-latex.txt','x') as f:
    f.write(model.tokenizer.tokenizer.batch_decode(output['pred_ids'],skip_special_tokens=True)[0])
save('completed.json',{'elapsed_seconds':time.monotonic()-start,
                      'rusage':list(resource.getrusage(resource.RUSAGE_SELF))})
print('generated; fidelity/render/validity pending',flush=True)
'''


def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def usage_bytes(path):
    return sum(p.lstat().st_blocks * 512 for p in [path, *path.rglob('*')])


def namespace():
    argv = ['/usr/bin/bwrap', '--die-with-parent', '--unshare-all', '--new-session',
            '--cap-drop', 'ALL', '--tmpfs', '/']
    # Empty ancestor directories are created by bwrap, not host-home binds.
    for path in [SETUP / 'env-phase2', SETUP / 'runtime/python']:
        argv += ['--ro-bind', str(path), str(path)]
    for source, target in [('/usr/lib','/usr/lib'),('/usr/lib64','/usr/lib64'),
                           ('/usr/share/fonts','/usr/share/fonts')]:
        if Path(source).exists():
            argv += ['--ro-bind',source,target]
    for source, target in [('/lib','/lib'),('/lib64','/lib64')]:
        argv += ['--ro-bind',source,target]
    argv += ['--ro-bind',str(SOURCE),'/upstream',
             '--ro-bind',str(SETUP / 'models/unimernet_base'),'/model',
             '--ro-bind',str(CROP),'/input.png',
             '--ro-bind',str(OUT / 'child.py'),'/runner.py',
             '--bind',str(OUT / 'work'),'/out', '--dev','/dev', '--proc','/proc',
             '--size',str(CAP),'--tmpfs','/tmp', '--remount-ro','/',
             '--chdir','/out','--clearenv']
    env = {'HOME':'/out','TMPDIR':'/tmp','XDG_CACHE_HOME':'/out/cache',
           'HF_HOME':'/out/hf','HF_HUB_OFFLINE':'1','TRANSFORMERS_OFFLINE':'1',
           'HF_HUB_DISABLE_TELEMETRY':'1','TOKENIZERS_PARALLELISM':'false',
           'OMP_NUM_THREADS':'1','OPENBLAS_NUM_THREADS':'1','MKL_NUM_THREADS':'1',
           'NUMEXPR_NUM_THREADS':'1','MPLCONFIGDIR':'/out/mpl','LANG':'C.UTF-8'}
    for key,value in env.items():
        argv += ['--setenv',key,value]
    return argv + [str(SETUP / 'env-phase2/bin/python'),'-I','-B','/runner.py','probe',FROZEN]


def run():
    # mkdir is the fail-closed one-attempt ledger; never clear or reuse it.
    OUT.mkdir()
    (OUT / 'work').mkdir()
    (OUT / 'child.py').write_text(CHILD)
    record = {'specs':['S3','S4','S6'],'status':'started','crop_sha256':sha(CROP),
              'runner_sha256':sha(Path(__file__)), 'new_download_bytes':1302913570,
              'host_namespaces':{n:os.readlink('/proc/self/ns/'+n) for n in ('net','pid','mnt','user','ipc','uts')},
              'limits':{'cpu_s':900,'wall_s':1200,'address_space_bytes':8*1024**3,
                        'output_bytes':CAP,'combined_disk_bytes':DISK,'active_cpu':1},
              'missing_proof':['No hard aggregate output/disk quota; 50ms host polling with reserve and RLIMIT_FSIZE.',
                               'RLIMIT_NPROC=16 is per real UID, not a cgroup subtree quota; Python audit also denies process creation.',
                               'No independent sandbox audit; system library trees are read-only, not hash-pinned.'],
              'fidelity':'pending','render_syntax':'not_run','mathematical_validity':'not_assessed'}
    meta = json.loads((SETUP / 'metadata/model-base.json').read_text())
    assert meta['sha'] == 'af898d48ebb1765cd3511d88f5d5f7c92279c731'
    record['model_assets'] = [{'path': 'models/unimernet_base/' + a['rfilename'], 'sha256': sha(SETUP / 'models/unimernet_base' / a['rfilename'])}
                              for a in meta['siblings']]
    lfs = {a['rfilename']: a['lfs']['sha256'] for a in meta['siblings'] if 'lfs' in a}
    for asset in record['model_assets']:
        name = asset['path'].rsplit('/', 1)[1]
        if name in lfs and lfs[name] != asset['sha256']:
            raise ValueError('pinned model asset hash mismatch')
    record['setup_disk_before'] = usage_bytes(SETUP)
    if record['setup_disk_before'] + 2*CAP >= DISK:
        raise ValueError('insufficient combined disk reserve')
    argv = namespace()
    record['argv'] = argv
    with (OUT / 'attempt.json').open('x') as f:
        json.dump(record,f,indent=2)
    (OUT / 'preflight').mkdir()
    preflight_argv = [str(OUT/'preflight') if x==str(OUT/'work') else
                      'preflight' if x=='probe' else x for x in argv]
    preflight = subprocess.run(preflight_argv,stdin=subprocess.DEVNULL,
                               capture_output=True,env={},timeout=15)
    record['preflight'] = {'argv':preflight_argv,'exit_code':preflight.returncode,
                           'stdout':preflight.stdout.decode(errors='replace'),
                           'stderr':preflight.stderr.decode(errors='replace')}
    with (OUT/'preflight-result.json').open('x') as f:
        json.dump(record['preflight'],f,indent=2)
    if preflight.returncode:
        record.update(status='partial',inference_started=False)
        for path in (OUT/'result.json', RESULT):
            with path.open('x') as f:
                json.dump(record,f,indent=2)
        print('partial')
        return 1
    started = time.monotonic()
    with (OUT / 'stdout').open('xb') as stdout, (OUT / 'stderr').open('xb') as stderr:
        process = subprocess.Popen(argv,stdin=subprocess.DEVNULL,stdout=stdout,stderr=stderr,env={},start_new_session=True)
        killed = None
        while process.poll() is None:
            elapsed = time.monotonic()-started
            size = sum(p.stat().st_size for p in OUT.rglob('*') if p.is_file())
            if elapsed > 1200 or size > CAP:
                killed = 'wall' if elapsed > 1200 else 'output'
                os.killpg(process.pid,signal.SIGKILL)
                break
            time.sleep(0.05)
        code = process.wait()
    record.update(exit_code=code,elapsed_seconds=time.monotonic()-started,killed_by_watcher=killed,
                  host_children_rusage=list(resource.getrusage(resource.RUSAGE_CHILDREN)),
                  stdout=(OUT/'stdout').read_text(errors='replace'),
                  stderr=(OUT/'stderr').read_text(errors='replace'),
                  setup_disk_after=usage_bytes(SETUP),probe_disk_after=usage_bytes(OUT))
    record['status'] = 'generated_pending_assessment' if code==0 and (OUT/'work/completed.json').exists() else 'partial'
    record['artifacts'] = {str(p.relative_to(OUT)):sha(p) for p in OUT.rglob('*') if p.is_file()}
    with (OUT/'result.json').open('x') as f:
        json.dump(record,f,indent=2)
    with RESULT.open('x') as f:
        json.dump(record,f,indent=2)
    print(record['status'])
    return 0 if record['status']=='generated_pending_assessment' else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sha256',help='required frozen crop SHA256; checked before any write')
    parser.add_argument('--crop',default=str(CROP),help='only the existing frozen equation2.png is accepted')
    parser.add_argument('--check',action='store_true',help='read-only input validation; no imports/model/ledger writes')
    args = parser.parse_args()
    try:
        if Path(args.crop).absolute()!=CROP or Path(args.crop).is_symlink():
            raise ValueError('only the frozen equation2.png path is allowed')
        if args.sha256 is None:
            raise ValueError('sha256 required')
        if not re.fullmatch('[0-9a-f]{64}',args.sha256):
            raise ValueError('sha256 must be 64 lowercase hexadecimal characters')
        if not CROP.is_file():
            raise ValueError('frozen crop missing')
        if args.sha256!=FROZEN or sha(CROP)!=FROZEN:
            raise ValueError('crop hash differs from frozen input')
        if args.check:
            print('input verified; no attempt consumed')
            return 0
        if OUT.exists() or RESULT.exists():
            raise ValueError('probe ledger already exists; no retry allowed')
        return run()
    except (ValueError,OSError) as exc:
        print('error: '+str(exc),file=sys.stderr)
        return 2


if __name__=='__main__':
    sys.exit(main())
