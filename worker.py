"""HelixFlow single-run worker. All command templates come from the trusted registry."""
import sys, json, os, shutil, hashlib, time, traceback, re, csv, math, statistics, importlib.util
import threading, subprocess, signal, tempfile, concurrent.futures as futures
from pathlib import Path
try:
    import psutil
except ImportError:
    psutil = None
lock=threading.Lock()
cancel_event=threading.Event()
pause_event=threading.Event()
active=set()
active_lock=threading.Lock()
class Cancelled(Exception): pass
BUILTIN_DEPENDENCIES = {
    'substrateQC': ('rdkit',),
    'confidenceQC': ('numpy',),
    'geometryQC': ('gemmi',),
    'plipQC': ('gemmi', 'rdkit', 'openbabel', 'plip'),
}
def emit(**kw):
    with lock:
        print(json.dumps(kw,ensure_ascii=False),flush=True)
def kill_process(proc):
    try:
        if os.name=='nt':
            # A .cmd wrapper or scientific tool may own child processes that
            # inherit the output pipes. Terminating only the launcher leaves
            # them running and can keep the run from releasing its pipes.
            subprocess.run(['taskkill','/PID',str(proc.pid),'/T','/F'],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=15)
        else:
            os.killpg(proc.pid,signal.SIGKILL)
    except (ProcessLookupError,PermissionError,OSError): pass
    except subprocess.TimeoutExpired:
        try: proc.kill()
        except (ProcessLookupError,PermissionError,OSError): pass
def terminate_active():
    with active_lock:
        for proc in list(active): kill_process(proc)
def resource_loop(root, started):
    """Publish occasional host and process-tree metrics alongside node events."""
    warm = False
    while True:
        payload = {'event': 'resources', 'ts': round(time.time(), 1), 'elapsed': round(time.time() - started, 1)}
        try:
            payload['diskFreeGB'] = round(shutil.disk_usage(root).free / 1e9, 2)
        except OSError:
            pass
        if psutil is not None:
            try:
                if not warm:
                    psutil.cpu_percent(interval=None)
                    warm = True
                vm = psutil.virtual_memory()
                payload.update(cpuPercent=round(psutil.cpu_percent(interval=None), 1),
                               memoryPercent=round(vm.percent, 1),
                               memoryUsedGB=round((vm.total - vm.available) / 1073741824, 2),
                               memoryTotalGB=round(vm.total / 1073741824, 2))
                proc = psutil.Process()
                tree = [proc] + proc.children(recursive=True)
                rss = 0
                cpu = 0.0
                for p in tree:
                    try:
                        rss += p.memory_info().rss
                        cpu += sum(p.cpu_times()[:2])
                    except (psutil.Error, OSError):
                        continue
                payload.update(workerRSSMB=round(rss / 1048576, 1), workerCPUPercent=round(cpu / max(0.1, time.time() - started) * 100, 1), processes=len(tree))
            except Exception:
                pass
        emit(**payload)
        time.sleep(0.75)
def control_loop():
    for line in sys.stdin:
        try:
            command=json.loads(line)
            if not isinstance(command,dict): continue
            if command.get('cancel') is True:
                cancel_event.set()
                emit(event='control',cancelled=True)
                terminate_active()
            elif isinstance(command.get('pause'),bool):
                if command['pause']: pause_event.set()
                else: pause_event.clear()
                emit(event='control',paused=command['pause'])
        except Exception as e: emit(event='error',error='控制指令无效: '+str(e))
def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for b in iter(lambda:f.read(1048576),b''): h.update(b)
    return h.hexdigest()
def values(path):
    with path.open(encoding='utf-8-sig') as f:
        r=csv.reader(f,delimiter='\t')
        if next(r,None)!=['sample_id','value']: raise ValueError('需要表头 sample_id 和 value，以 Tab 分隔')
        a={}
        for key,v in r:
            if not re.fullmatch(r'[\w.-]+',key) or key in a or not math.isfinite(float(v)): raise ValueError('空值、无效 ID、重复 ID 或非有限数值')
            a[key]=float(v)
        if not a: raise ValueError('输入无数据')
        return a
def fasta(path):
    seq={}
    for line in path.read_text().splitlines():
        if not line.strip(): continue
        if line.startswith('>'):
            k=line[1:].split()[0]
            if k in seq or not re.fullmatch(r'[\w.|-]+',k): raise ValueError('重复或无效 FASTA ID')
            seq[k]=''
        elif seq: seq[k]+=line.strip().upper()
        else: raise ValueError('FASTA 缺失标题')
    if not seq: raise ValueError('空 FASTA')
    return seq
def builtin(op,i,o,p,s):
    if op=='source':
        if s.get('path'):
            original=Path(s['path']).expanduser().resolve(strict=True)
            try: os.symlink(original,o['file'])
            except OSError:
                if os.name!='nt': raise
                shutil.copyfile(original,o['file'])
        else: o['file'].write_text(s['sample'])
    elif op=='scale':
        a=values(i['table']); x=list(a.values()); m=p['method']
        if m=='zscore':
            mu=statistics.mean(x); sd=statistics.pstdev(x)
            if not sd: raise ValueError('常量特征，无法进行 Z-score')
            a={k:(v-mu)/sd for k,v in a.items()}
        if m=='rank':
            import bisect
            x.sort()
            a={k:(bisect.bisect_left(x,v)+bisect.bisect_right(x,v)+1)/2 for k,v in a.items()}
        o['table'].write_text('sample_id\tvalue\n'+''.join(f'{k}\t{v:.12g}\n' for k,v in a.items()))
    elif op=='merge':
        a,b=values(i['left']),values(i['right']); ids=[k for k in a if k in b]
        if len(ids)<p['minPairs']: raise ValueError(f"共有样本 {len(ids)} < 要求 {p['minPairs']}，检查 ID 与缺失值")
        o['pairs'].write_text(''.join(f'{k}\t{a[k]}\t{b[k]}\n' for k in ids))
        o['qc'].write_text(f'配对 {len(ids)} · 仅左侧 {len(a)-len(ids)} · 仅右侧 {len(b)-len(ids)}\n')
    elif op=='correlate':
        x,y=zip(*[(float(a),float(b)) for k,a,b in csv.reader(i['pairs'].open(),delimiter='\t')])
        r=statistics.correlation(x,y)
        if not math.isfinite(r): raise ValueError('相关系数不可计算')
        o['summary'].write_text(f'n = {len(x)} · Pearson r = {r:.5f}\n')
    elif op=='sortPairs':
        rows=[line.split('\t') for line in i['pairs'].read_text(encoding='utf-8').splitlines() if line]
        if any(len(row)!=3 for row in rows): raise ValueError('配对表需要三列：样本 ID 与两个特征值')
        o['pairs'].write_text(''.join('\t'.join(row)+'\n' for row in sorted(rows,key=lambda row:row[0])))
    elif op=='report':
        o['report'].write_text('# 配对特征描述性分析\n\n'+i['summary'].read_text()+'\n'+i['qc'].read_text()+'\n样本 ID / 左特征 / 右特征\n\n'+i['pairs'].read_text()+'\n仅描述相关性，未进行因果推断或多重检验。\n')
    elif op=='audit':
        f=i['file']
        with f.open('rb') as reader: lines=sum(chunk.count(b'\n') for chunk in iter(lambda:reader.read(1048576),b''))
        o['stats'].write_text(f'bytes={f.stat().st_size}\nnewlines={lines}\nsha256={sha(f)}\n')
    elif op=='fasta':
        a=fasta(i['fasta']); good=[]; rows=['id\tlength\tnonstandard\tstatus']
        for k,v in a.items():
            n=sum(c not in 'ACDEFGHIKLMNPQRSTVWY' for c in v)
            ok=not n and len(v)>=p['minLength']
            rows.append(f'{k}\t{len(v)}\t{n}\t'+('PASS' if ok else 'REVIEW'))
            if ok: good.append(f'>{k}\n{v}\n')
        o['qc'].write_text('\n'.join(rows)+'\n'); o['clean'].write_text(''.join(good))
    elif op=='design':
        a=fasta(i['seq']); scores=values(i['scores'])
        if set(a)-set(scores): raise ValueError('有候选缺失评分')
        ids=sorted(a,key=lambda k:(-scores[k],k))
        o['selected'].write_text(''.join(f'>{k}\n{a[k]}\n' for k in ids if scores[k]>=p['minimum']))
        o['review'].write_text('id\tscore\tstatus\n'+''.join(f'{k}\t{scores[k]}\t'+('NO_QC_SEQUENCE' if k not in a else 'SELECT' if scores[k]>=p['minimum'] else 'LOW')+'\n' for k in scores))
    elif op in ('riffDesign','riffMotifs','riffScreen','riffRefine','riffEvaluate','riffDiversify'):
        # Riff-Diff compute is not vendored. A stage produces a typed handoff plan:
        # own outputs are new files, never a claim that the upstream run completed.
        d = {'schema': 'helixflow.riff-diff/v1', 'stage': op[4:].lower(), 'status': 'not_run'}
        if op == 'riffDesign':
            if not os.path.isabs(Path(p['out']).expanduser()): raise ValueError('运行根目录须为绝对路径')
            repo = Path(p['repo']).expanduser()
            checkpoint = Path(p['out']).expanduser() / 'checkpoints'
            d.update(repo=str(repo), python=p['python'], checkpoint=str(checkpoint), jobstarter=p['jobstarter'], gpus=p['gpus'], theozyme=str(i['theozyme']))
            d['commands'] = [
                [p['python'], str(repo/'create_fragment_library.py'), '--input_json', str(repo/'examples/inputs/in.json'), '--working_dir', str(checkpoint/'motif_library')],
                [p['python'], str(repo/'structure_generation.py'), '--working_dir', str(checkpoint/'structure_generation')],
            ]
            d['input'] = str(i['input'])
        else:
            port='plan' if op=='riffMotifs' else 'library' if op=='riffScreen' else 'screened' if op=='riffRefine' else 'refined' if op=='riffEvaluate' else 'evaluated'
            try: d['prior'] = json.loads(i[port].read_text(encoding='utf-8'))
            except (ValueError, KeyError): raise ValueError('上一阶段设计计划无效')
            if d['prior'].get('schema') != 'helixflow.riff-diff/v1': raise ValueError('不是 Riff-Diff 设计计划')
            d['params'] = {k: v for k, v in p.items()}
            d['note'] = '此阶段只交接设计与输入文件；请按 Riff-Diff 说明在上游环境执行。'
        o['library' if op == 'riffMotifs' else 'screened' if op == 'riffScreen' else 'refined' if op == 'riffRefine' else 'evaluated' if op == 'riffEvaluate' else 'variants' if op == 'riffDiversify' else 'plan'].write_text(json.dumps(d, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    elif op in OPS:
        OPS[op](i,o,p,s)
    else: raise ValueError('unknown builtin '+op)
def main(cfg):
    root=Path(cfg['root']).expanduser().resolve()
    jobs=cfg['jobs']; run=root/cfg['id']
    ways={}; errors=[]
    parent=root
    while not parent.exists(): parent=parent.parent
    if not parent.is_dir() or not os.access(parent,os.W_OK|os.X_OK):errors.append('运行目录不可写 '+str(parent))
    for j in jobs:
        for module in BUILTIN_DEPENDENCIES.get(j.get('builtin'), ()):
            try: available=importlib.util.find_spec(module) is not None
            except (ImportError, ValueError): available=False
            if not available:
                errors.append(f"{j['id']} 缺少 Python 依赖 {module}；请选择安装该模块的科研执行环境")
        src=j.get('source')
        if src is not None:
            if src.get('path'):
                f=Path(src['path']).expanduser()
                if not f.is_absolute() or not f.is_file() or not os.access(f,os.R_OK): errors.append(j['id']+' 数据不可读或路径不为绝对路径')
            elif src.get('sample') is None: errors.append(j['id']+' 需要登记服务器文件 files')
        if j.get('argv'):
            exe=j['argv'][0]; resolved=shutil.which(exe)
            if not resolved: errors.append(j['id']+' 找不到 '+exe)
            else: ways[j['tool']]=str(Path(resolved).absolute()); j['argv'][0]=ways[j['tool']]
    emit(event='preflight',root=str(root),tools=ways,errors=errors,freeGB=round(shutil.disk_usage(parent).free/1e9,2))
    if errors or cfg['mode']=='check': return 1 if errors else 0
    # Import scientific extensions on the main thread before parallel nodes
    # start. RDKit imports NumPy internally, and concurrent first imports from
    # substrateQC and confidenceQC worker threads can deadlock importlib.
    preload = {
        'rdkit': ('rdkit.Chem', 'rdkit.Chem.rdMolDescriptors', 'rdkit.Chem.Descriptors'),
        'numpy': ('numpy',),
        'gemmi': ('gemmi',),
    }
    needed = {module for j in jobs for module in BUILTIN_DEPENDENCIES.get(j.get('builtin'), ())}
    # openbabel/plip are used inside the PLIP compatibility subprocess, not
    # imported by the parent worker. Preload only the parent's modules above.
    for module in sorted(needed & preload.keys()):
        for import_name in preload[module]:
            importlib.import_module(import_name)
    run.mkdir(parents=True,mode=0o700,exist_ok=False)
    # Start reading control messages only after native extensions are loaded.
    # A Python thread blocked in buffered sys.stdin can otherwise prevent
    # NumPy/RDKit imports in another thread from completing on Windows.
    threading.Thread(target=control_loop,daemon=True).start()
    threading.Thread(target=resource_loop,args=(root,time.time()),daemon=True).start()
    emit(event='start',path=str(run))
    paths={j['id']+'.'+k:run/j['id']/v for j in jobs for k,v in j['outputs'].items()}
    state={};records={};prev={}
    if cfg.get('resume'):
        try:
            old=json.loads((Path(cfg['resume'])/'manifest.json').read_text(encoding='utf-8'))
            if isinstance(old.get('records'),dict): prev=old['records']
        except (OSError,ValueError): prev={}
    def manifest():
        tmp=run/'manifest.json.tmp'
        tmp.write_text(json.dumps({'state':state,'records':records},ensure_ascii=False,indent=2))
        os.replace(tmp,run/'manifest.json')
    engine_id='|'.join([str(cfg.get('engine') or ''),sys.version,sys.executable])
    def program_fingerprint(j):
        if j.get('builtin'): return 'engine:'+hashlib.sha256(engine_id.encode()).hexdigest()
        exe=Path(j['argv'][0]).resolve(strict=True)
        return 'executable:'+str(exe)+':'+sha(exe)
    def reuse(j,d,incoming,program):
        """Only reuse complete, content-addressed outputs from this workflow's previous run."""
        rec=prev.get(j['id'])
        if not isinstance(rec,dict) or rec.get('status')!='ok' or j['tool']=='source': return None
        if rec.get('tool')!=j['tool'] or rec.get('params')!=j['params'] or rec.get('inputs')!=j['inputs']: return None
        if rec.get('program')!=program: return None
        if rec.get('inputHashes')!=incoming: return None
        old=Path(cfg['resume']).resolve();expected=set(j['outputs'])
        if not isinstance(rec.get('files'),list) or {x.get('port') for x in rec['files'] if isinstance(x,dict)}!=expected: return None
        for f in rec['files']:
            if not isinstance(f,dict) or not isinstance(f.get('path'),str) or not isinstance(f.get('sha256'),str) or type(f.get('bytes')) is not int: return None
            p=Path(f['path']).resolve()
            if p.parent!=(old/j['id']).resolve() or p.is_symlink() or not p.is_file() or p.stat().st_size!=f['bytes'] or sha(p)!=f['sha256']: return None
        d.mkdir()
        files=[]
        for f in rec['files']:
            target=d/Path(f['path']).name
            shutil.copyfile(f['path'],target)
            if sha(target)!=f['sha256']: raise ValueError('复用文件校验失败，请重新运行该节点')
            files.append(dict(port=f['port'],path=str(target),bytes=f['bytes'],sha256=f['sha256']))
        return files
    def task(j):
        key=j['id']; d=run/key; start=time.monotonic()
        if cancel_event.is_set():
            return dict(id=key,tool=j['tool'],params=j['params'],inputs=j['inputs'],status='cancelled',error='任务已取消',seconds=0.0)
        i={k:paths[v] for k,v in j['inputs'].items()}; o={k:d/v for k,v in j['outputs'].items()}
        try: incoming={k:sha(f) for k,f in i.items()}
        except OSError:
            if d.exists(): shutil.rmtree(d,ignore_errors=True)
            return dict(id=key,tool=j['tool'],params=j['params'],inputs=j['inputs'],status='failed',error='上游输出不可读，无法继续',seconds=0.0)
        program=None
        try: files=reuse(j,d,incoming,program_fingerprint(j))
        except (OSError,ValueError):
            files=None
            if d.exists(): shutil.rmtree(d,ignore_errors=True)
        if files is None: d.mkdir()
        if program is None:
            try: program=program_fingerprint(j)
            except (OSError,ValueError,KeyError): pass
        emit(event='node',id=key,status='running')
        if files is not None:
            result=dict(id=key,tool=j['tool'],params=j['params'],inputs=j['inputs'],inputHashes=incoming,program=program,status='ok',files=files,seconds=0.0,reused=True)
            emit(event='node',**result);return result
        log=d/'tool.log'; result={'id':key,'tool':j['tool'],'params':j['params'],'inputs':j['inputs'],'inputHashes':incoming,'program':program}
        try:
            if j.get('builtin'): builtin(j['builtin'],i,o,j['params'],j.get('source'))
            else:
                def resolve(match):return str((i if match[1]=='in' else o)[match[2]])
                argv=[re.sub(r'\{(in|out)\.(\w+)\}',resolve,x) for x in j['argv']]
                result['argv']=argv
                with log.open('wb') as err:
                    stdout=o[j['stdout']].open('wb') if j.get('stdout') else err
                    with stdout:
                        proc=subprocess.Popen(argv,cwd=d,stdin=subprocess.DEVNULL,stdout=stdout,stderr=err,start_new_session=True)
                        with active_lock: active.add(proc)
                        try: code=proc.wait(timeout=cfg['timeout'])
                        except subprocess.TimeoutExpired:
                            kill_process(proc);proc.wait();raise
                        finally:
                            with active_lock: active.discard(proc)
                        if cancel_event.is_set(): raise Cancelled('用户已取消')
                        if code: raise RuntimeError('工具退出码 '+str(code))
            if log.is_file():
                with log.open('rb') as f:
                    f.seek(max(0, log.stat().st_size - 1200))
                    tail = f.read().decode(errors='replace').strip()
                if tail: result['logTail'] = tail
            files=[]
            for k,f in o.items():
                if not f.is_file() or (not j.get('source') and (f.is_symlink() or f.resolve().parent!=d)):raise ValueError('缺少或无效输出 '+k)
                size=f.stat().st_size
                if not size and k not in j['allowEmpty']:raise ValueError('空输出 '+k+'，请核查数据和筛选条件')
                files.append(dict(port=k,path=str(f),bytes=size,sha256=sha(f)))
            result.update(status='ok',files=files)
        except Cancelled as e:
            result.update(status='cancelled',error=str(e) or '用户已取消')
        except Exception as e:
            error=str(e)
            if log.exists():
                with log.open('rb') as f:
                    f.seek(max(0,log.stat().st_size-1200));error+=' '+f.read().decode(errors='replace')
            result.update(status='failed',error=error[:1600])
        result['seconds']=round(time.monotonic()-start,3)
        emit(event='node',**result);return result
    pending=list(jobs);running={}
    with futures.ThreadPoolExecutor(max_workers=cfg['parallel']) as pool:
        while pending or running:
            if cancel_event.is_set():
                for j in pending:
                    result=dict(id=j['id'],tool=j['tool'],params=j['params'],inputs=j['inputs'],status='cancelled',error='用户已取消',seconds=0.0)
                    state[j['id']]='cancelled';records[j['id']]=result;emit(event='node',**result)
                pending.clear()
            elif pause_event.is_set():
                if running:
                    for f in futures.wait(running,return_when=futures.FIRST_COMPLETED).done:
                        k=running.pop(f);records[k]=f.result();state[k]=records[k]['status']
                    manifest()
                else: time.sleep(.08)
                continue
            for j in pending[:]:
                deps=[x.split('.')[0] for x in j['inputs'].values()]
                if not all(x in state for x in deps): continue
                if any(state[x]!='ok' for x in deps):
                    state[j['id']]='blocked';records[j['id']]=dict(id=j['id'],tool=j['tool'],params=j['params'],inputs=j['inputs'],status='blocked',error='上游节点未成功',seconds=0.0);emit(event='node',**records[j['id']])
                else: running[pool.submit(task,j)]=j['id']
                pending.remove(j)
            manifest()
            if running:
                for f in futures.wait(running,return_when=futures.FIRST_COMPLETED).done:
                    k=running.pop(f);records[k]=f.result();state[k]=records[k]['status']
                manifest()
            elif pending and not any(all(x.split('.')[0] in state for x in j['inputs'].values()) for j in pending):raise ValueError('无法解析依赖')
    manifest()
    emit(event='done',state=state)
    return int(any(x!='ok' for x in state.values()))
if __name__=='__main__':
    os.umask(0o077)
    os.environ['LC_ALL']='C'
    if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
    try:
        cfg=json.loads(sys.stdin.readline())
        sys.exit(main(cfg))
    except Exception as e: emit(event='error',error=str(e));sys.exit(2)
