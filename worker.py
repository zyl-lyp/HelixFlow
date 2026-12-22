"""HelixFlow single-run worker. All command templates come from the trusted registry."""
import sys, json, os, shutil, hashlib, time, traceback, re, csv, math, statistics
import threading, subprocess, signal, tempfile, concurrent.futures as futures
from pathlib import Path
lock=threading.Lock()
def emit(**kw):
    with lock:
        print(json.dumps(kw,ensure_ascii=False),flush=True)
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
        if s.get('path'): os.symlink(Path(s['path']).expanduser().resolve(strict=True),o['file'])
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
    else: raise ValueError('unknown builtin '+op)
def main(cfg):
    root=Path(cfg['root']).expanduser().resolve()
    jobs=cfg['jobs']; run=root/cfg['id']
    ways={}; errors=[]
    parent=root
    while not parent.exists(): parent=parent.parent
    if not parent.is_dir() or not os.access(parent,os.W_OK|os.X_OK):errors.append('运行目录不可写 '+str(parent))
    for j in jobs:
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
    run.mkdir(parents=True,mode=0o700,exist_ok=False)
    emit(event='start',path=str(run))
    paths={j['id']+'.'+k:run/j['id']/v for j in jobs for k,v in j['outputs'].items()}
    state={};records={}
    def task(j):
        key=j['id']; d=run/key; d.mkdir(); start=time.monotonic()
        emit(event='node',id=key,status='running')
        i={k:paths[v] for k,v in j['inputs'].items()}; o={k:d/v for k,v in j['outputs'].items()}
        log=d/'tool.log'; result={'id':key,'tool':j['tool'],'params':j['params'],'inputs':j['inputs']}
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
                        try: code=proc.wait(timeout=cfg['timeout'])
                        except subprocess.TimeoutExpired:
                            os.killpg(proc.pid,signal.SIGKILL);proc.wait();raise
                        if code: raise RuntimeError('工具退出码 '+str(code))
            files=[]
            for k,f in o.items():
                if not f.is_file() or (not j.get('source') and (f.is_symlink() or f.resolve().parent!=d)):raise ValueError('缺少或无效输出 '+k)
                size=f.stat().st_size
                if not size and k not in j['allowEmpty']:raise ValueError('空输出 '+k+'，请核查数据和筛选条件')
                files.append(dict(port=k,path=str(f),bytes=size,sha256=sha(f)))
            result.update(status='ok',files=files)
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
            for j in pending[:]:
                deps=[x.split('.')[0] for x in j['inputs'].values()]
                if not all(x in state for x in deps): continue
                if any(state[x]!='ok' for x in deps):
                    state[j['id']]='blocked';emit(event='node',id=j['id'],status='blocked')
                else: running[pool.submit(task,j)]=j['id']
                pending.remove(j)
            if running:
                for f in futures.wait(running,return_when=futures.FIRST_COMPLETED).done:
                    k=running.pop(f);records[k]=f.result();state[k]=records[k]['status']
            elif pending and not any(all(x.split('.')[0] in state for x in j['inputs'].values()) for j in pending):raise ValueError('无法解析依赖')
    (run/'manifest.json').write_text(json.dumps({'state':state,'records':records},ensure_ascii=False,indent=2))
    emit(event='done',state=state)
    return int(any(x!='ok' for x in state.values()))
if __name__=='__main__':
    os.umask(0o077)
    os.environ['LC_ALL']='C'
    try: sys.exit(main(json.load(sys.stdin)))
    except Exception as e: emit(event='error',error=str(e));sys.exit(2)
