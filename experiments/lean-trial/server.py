import json,subprocess,sys,time,threading,queue,os
root,file,line,col=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4])
p=subprocess.Popen(['lake','serve'],cwd=root,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
q=queue.Queue(); t0=time.time(); ids=iter(range(1,999))
def rd():
    while True:
        n=0
        while True:
            h=p.stdout.readline()
            if not h: return
            if h==b'\r\n': break
            if h.lower().startswith(b'content-length'): n=int(h.split(b':')[1])
        q.put(json.loads(p.stdout.read(n)))
threading.Thread(target=rd,daemon=True).start()
def send(m):
    b=json.dumps({'jsonrpc':'2.0',**m}).encode(); p.stdin.write(b'Content-Length: %d\r\n\r\n'%len(b)+b); p.stdin.flush()
diags={}
def until(f,limit):
    end=time.time()+limit
    while time.time()<end:
        try: m=q.get(timeout=1)
        except queue.Empty: continue
        if m.get('method')=='textDocument/publishDiagnostics': diags[m['params'].get('version')]=m['params']['diagnostics']
        if 'id' in m and 'method' in m: send({'id':m['id'],'result':None})
        if f(m): return m
    raise SystemExit('timeout')
def ask(method,params,limit=60):
    i=next(ids); s=time.time(); send({'id':i,'method':method,'params':params}); r=until(lambda m:m.get('id')==i and 'method' not in m,limit); return r.get('result',r.get('error')),time.time()-s
def rss():
    tot=0;peak=0
    ps=subprocess.run(['ps','-eo','pid,ppid,rss,args'],capture_output=True,text=True).stdout.split('\n')[1:]
    rows=[l.split(None,3) for l in ps if l.strip()]; kids={p.pid}
    for _ in range(6): kids|={int(r[0]) for r in rows if int(r[1]) in kids}
    out=[]
    for k in kids:
        try:
            d=dict(x.split(':',1) for x in open(f'/proc/{k}/smaps_rollup').read().split('\n')[1:] if ':' in x); out.append((k,int(d['Pss'].split()[0])//1024,int(d['Private_Dirty'].split()[0])//1024))
        except Exception: pass
    return out
uri='file://'+os.path.join(root,file); text=open(os.path.join(root,file)).read()
print('initialize %.1fs'%ask('initialize',{'processId':None,'rootUri':'file://'+root,'capabilities':{}})[1]); send({'method':'initialized','params':{}})
s=time.time(); send({'method':'textDocument/didOpen','params':{'textDocument':{'uri':uri,'languageId':'lean4','version':1,'text':text},'dependencyBuildMode':'never'}})
done=lambda m:m.get('method')=='$/lean/fileProgress' and m['params']['processing']==[]
until(done,240); print('open and check whole file %.1fs'%(time.time()-s))
time.sleep(1); r,t=ask('$/lean/plainGoal',{'textDocument':{'uri':uri},'position':{'line':line,'character':col}}); print('goal %.3fs\n%s'%(t,'\n'.join((r or {}).get('goals',['none']))))
print('diagnostics:',[(d['severity'],d['range']['start']['line']+1,d['message'][:160]) for d in list(diags.values())[-1]] if diags else None)
bad=text.replace('field_simp\n','skip\n',1); s=time.time()
send({'method':'textDocument/didChange','params':{'textDocument':{'uri':uri,'version':2},'contentChanges':[{'text':bad}]}}); until(done,120); time.sleep(.5)
try: until(lambda m:False,1)
except SystemExit: pass
print('after breaking the last step, checked in %.1fs:'%(time.time()-s-1.5),[(d['severity'],d['range']['start']['line']+1,d['message'][:120]) for d in diags.get(2,[])])
print('memory MB (pid, share, own):',rss())
p.terminate(); p.wait(10)
