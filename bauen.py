import os,shutil,hashlib,json
D=os.path.dirname(os.path.abspath(__file__));S=D+'/quelle';shutil.copytree(S,D,dirs_exist_ok=True)
F=sorted(os.path.relpath(os.path.join(r,f),S) for r,_,fs in os.walk(S) for f in fs)
h=hashlib.sha256(b''.join(open(f'{D}/{f}','rb').read() for f in F)).hexdigest()[:6];v='1.0-'+h
for f in ('app.js','sw.js'):
    t=open(f'{D}/{f}').read().replace('__VERSION__',v).replace('__FILES__',json.dumps(['./']+[f for f in F if f not in('sw.js','index.html')]));open(f'{D}/{f}','w').write(t)
print(v,sum(os.path.getsize(f'{D}/{f}') for f in F)//1024,'KB')
