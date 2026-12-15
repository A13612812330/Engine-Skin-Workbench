"""Static resource adapters. Never executes an imported program or its scripts."""
from pathlib import Path, PurePosixPath
from zipfile import ZipFile, ZIP_DEFLATED
from collections import defaultdict, deque
from urllib.parse import urlsplit, urljoin, unquote, quote
from importlib.util import find_spec
import sys, os, json, uuid, hashlib, shutil, struct, io, re, stat, time
try:
    from PIL import Image
except ImportError:
    Image=None

LIMIT=160*1024*1024
SOURCE_LIMIT=2*1024*1024*1024
IMAGE_LIMIT=32*1024*1024
IMAGE_EXT={'.png','.jpg','.jpeg','.webp','.bmp','.tga','.dds','.ico'}
VIEW_EXT={'.exml','.prefab','.scene','.fire','.meta','.atlas','.pack'}
SKIP={'.git','.runtime','__pycache__','node_modules','library','temp','obj','logs','__macosx','.workstation-intake'}
NATIVE_EXT={'.pak','.uasset','.rpa','.ctex','.stex','.ktx','.pvr','.fui','.vpk','.obb'}
if Image:Image.MAX_IMAGE_PIXELS=20000000

def dump(path,value):
    path=Path(path);tmp=path.with_name(path.name+'.tmp')
    tmp.write_text(json.dumps(value,ensure_ascii=False),encoding='utf8');os.replace(tmp,path)

def digest(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def safe(name):
    if not isinstance(name,str) or not name or len(name)>600 or '\\' in name or any(ord(c)<32 for c in name):raise ValueError('资源路径无效')
    parts=name.rstrip('/').split('/')
    if any(p in ('','..','.','__proto__','prototype','constructor') or ':' in p or p.endswith((' ','.')) or re.match(r'^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)',p,re.I) for p in parts):raise ValueError('归档路径不安全')
    return '/'.join(parts)

def files(root):
    count=0;total=0
    for current,dirs,names in os.walk(root,followlinks=False):
        dirs[:]=sorted(d for d in dirs if d.lower() not in SKIP and not (Path(current)/d).is_symlink() and not os.path.isjunction(Path(current)/d))
        for name in sorted(names):
            p=Path(current)/name
            if p.is_symlink() or not p.is_file():continue
            rel=safe(p.relative_to(root).as_posix())
            count+=1;total+=p.stat().st_size
            if count>100000 or total>SOURCE_LIMIT:raise ValueError('来源超过 10 万文件或 2 GB，请选择资源子目录')
            yield rel,p

def unzip(path,target):
    with ZipFile(path) as z:
        entries=z.infolist();seen=set();total=0
        if len(entries)>100000:raise ValueError('归档文件数超过 10 万')
        for row in entries:
            name=safe(row.filename.rstrip('/'))
            if name.casefold() in seen:raise ValueError('归档存在大小写冲突路径')
            seen.add(name.casefold());total+=row.file_size
            if row.flag_bits&1 or stat.S_ISLNK(row.external_attr>>16):raise ValueError('加密或链接归档尚不支持')
            if total>SOURCE_LIMIT:raise ValueError('归档展开超过 2 GB')
        target.mkdir(parents=True,exist_ok=True)
        for row in entries:
            p=target/safe(row.filename.rstrip('/'))
            if row.is_dir():p.mkdir(parents=True,exist_ok=True)
            else:
                p.parent.mkdir(parents=True,exist_ok=True)
                with z.open(row) as src,p.open('wb') as out:shutil.copyfileobj(src,out)

def asar_header(path):
    with path.open('rb') as f:
        head=f.read(16)
        if len(head)!=16:raise ValueError('ASAR 文件头不完整')
        a,b,c,n=struct.unpack('<4I',head)
        if a!=4 or b<8 or b>64*1024*1024 or n>b-8 or c!=b-4:raise ValueError('ASAR 头结构无效')
        obj=json.loads(f.read(n))
    rows=[]
    def walk(node,prefix=''):
        for name,value in node.get('files',{}).items():
            name=safe(prefix+name)
            if 'files' in value:walk(value,name+'/')
            elif 'link' in value:raise ValueError('ASAR 内含链接，需要原工程处理')
            else:rows.append((name,value))
    walk(obj)
    if len(rows)>100000:raise ValueError('ASAR 文件数过多')
    return obj,rows,8+b

def extract_asar(path,target):
    _,rows,base=asar_header(path);size=path.stat().st_size;total=0
    with path.open('rb') as f:
        for name,record in rows:
            if record.get('unpacked'):continue
            offset=int(record['offset']);length=int(record['size']);total+=length
            if offset<0 or length<0 or base+offset+length>size or total>SOURCE_LIMIT:raise ValueError('ASAR 数据范围无效')
            p=target/name;p.parent.mkdir(parents=True,exist_ok=True)
            f.seek(base+offset)
            with p.open('wb') as out:
                remaining=length
                while remaining:
                    data=f.read(min(1048576,remaining));remaining-=len(data)
                    if not data:raise ValueError('ASAR 内容不完整')
                    out.write(data)
    return rows

def write_asar(path,target,changes):
    obj,rows,base=asar_header(path);payload=[];offset=0
    with path.open('rb') as f:
        for name,record in rows:
            if record.get('unpacked'):continue
            f.seek(base+int(record['offset']));data=changes.get(name)
            if data is None:data=f.read(int(record['size']))
            record['offset']=str(offset);record['size']=len(data);offset+=len(data);payload.append(data)
            if 'integrity' in record:
                block=int(record['integrity'].get('blockSize') or 4194304)
                record['integrity']={'algorithm':'SHA256','hash':hashlib.sha256(data).hexdigest(),'blockSize':block,
                    'blocks':[hashlib.sha256(data[i:i+block]).hexdigest() for i in range(0,len(data),block)]}
    header=json.dumps(obj,ensure_ascii=False,separators=(',',':')).encode();padding=(-len(header))%4
    target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('wb') as out:
        out.write(struct.pack('<4I',4,8+len(header)+padding,4+len(header)+padding,len(header)))
        out.write(header+b'\0'*padding)
        for data in payload:out.write(data)

def pck_entries(path):
    size=path.stat().st_size
    with path.open('rb') as f:
        if f.read(4)!=b'GDPC':raise ValueError('PCK 文件头不符')
        version,major,minor,patch=struct.unpack('<4I',f.read(16))
        if version not in (1,2):raise ValueError('暂支持 PCK 格式 1、2')
        base=0
        if version==2:
            flags,base=struct.unpack('<IQ',f.read(12))
            if flags&1:raise ValueError('PCK 目录已加密，需要未加密资源或源工程')
        f.read(64);count=struct.unpack('<I',f.read(4))[0]
        if count>100000:raise ValueError('PCK 文件数过多')
        entries=[]
        for _ in range(count):
            length=struct.unpack('<I',f.read(4))[0]
            if length>4096:raise ValueError('PCK 路径过长')
            name=f.read(length).rstrip(b'\0').decode('utf8').removeprefix('res://');safe(name)
            position=f.tell();offset,length=struct.unpack('<QQ',f.read(16));md5=f.read(16)
            flags=struct.unpack('<I',f.read(4))[0] if version==2 else 0
            if flags&1:raise ValueError('PCK 文件已加密，需要未加密资源或源工程')
            if flags&2:continue
            if base+offset+length>size:raise ValueError('PCK 文件范围无效')
            entries.append({'name':name,'offset':base+offset,'size':length,'position':position,'base':base})
        return entries

def extract_pck(path,target):
    rows=pck_entries(path);total=0
    with path.open('rb') as f:
        for row in rows:
            total+=row['size']
            if total>SOURCE_LIMIT:raise ValueError('PCK 展开超过 2 GB')
            p=target/row['name'];p.parent.mkdir(parents=True,exist_ok=True);f.seek(row['offset'])
            with p.open('wb') as out:out.write(f.read(row['size']))
    return rows

def write_pck(path,target,changes):
    rows={r['name']:r for r in pck_entries(path)};shutil.copy2(path,target)
    with target.open('r+b') as f:
        for name,data in changes.items():
            row=rows[name];f.seek(0,2);f.write(b'\0'*((-f.tell())%16));offset=f.tell();f.write(data)
            f.seek(row['position']);f.write(struct.pack('<QQ',offset-row['base'],len(data)));f.write(hashlib.md5(data).digest())

def h5_download(url,target,progress):
    from concurrent.futures import ThreadPoolExecutor
    from h5_discovery import Discovery
    import requests, threading
    start=urlsplit(url)
    if start.scheme not in ('http','https') or start.username or start.password:raise ValueError('请输入 HTTP 或 HTTPS 的 H5 链接')
    base=urljoin(url,'.');base_path=unquote(urlsplit(base).path)
    queue=deque();seen=set();scheduled=set();downloaded={};failed=[];total=0
    discovery=Discovery();local=threading.local();deadline=time.monotonic()+600
    def enqueue(value,context):
        value=value.replace('\\/','/').strip().strip('"\'')
        if not value or value.startswith(('data:','blob:','javascript:','#')):return
        link=urljoin(base,value[3:]) if value.startswith('/@/') else urljoin(context,value)
        parts=urlsplit(link);link=parts._replace(fragment='').geturl()
        path=unquote(parts.path)
        if parts.scheme!=start.scheme or parts.netloc!=start.netloc or not path.startswith(base_path) or parts.username or parts.password:
            if len(discovery.excluded)<1000:discovery.excluded.add(parts.scheme+'://'+parts.netloc+parts.path)
            return
        try:safe(path[len(base_path):] or 'index.html')
        except ValueError:return
        if link not in scheduled:
            scheduled.add(link);queue.append(link)
    def fetch(current):
        if not hasattr(local,'session'):local.session=requests.Session()
        with local.session.get(current,timeout=(8,18),stream=True,allow_redirects=False) as response:
            response.raise_for_status()
            if 300<=response.status_code<400:raise ValueError('重定向未自动跟随')
            data=bytearray()
            for chunk in response.iter_content(65536):
                data.extend(chunk)
                if len(data)>32*1024*1024:raise ValueError('单资源超过 32 MB')
            return bytes(data)
    enqueue(url,url)
    with ThreadPoolExecutor(max_workers=6) as pool:
        while queue:
            if time.monotonic()>deadline:failed.append({'url':'remaining','error':'达到本次 600 秒采集时限，剩余 '+str(len(queue))+' 项'});break
            batch=[]
            while queue and len(batch)<6 and len(seen)<9000:
                current=queue.popleft();seen.add(current);batch.append((current,pool.submit(fetch,current)))
            if not batch:failed.append({'url':'remaining','error':'达到 9000 个请求上限'});break
            exhausted=False
            for current,future in batch:
                try:
                    data=future.result()
                    rel=safe(unquote(urlsplit(current).path)[len(base_path):] or 'index.html')
                    if rel in downloaded and downloaded[rel]!=current:raise ValueError('相同路径存在不同查询版本')
                    if total+len(data)>LIMIT:exhausted=True;raise ValueError('达到 160 MB 采集体积上限')
                    total+=len(data);p=target/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(data);downloaded[rel]=current
                    try:
                        for ref in discovery.consume(rel,data):enqueue(ref,current)
                    except (ValueError,TypeError,KeyError,IndexError,RecursionError) as error:
                        discovery.diagnostics.append({'path':rel,'reason':str(error)[:180]})
                    progress('H5 已下载 '+str(len(downloaded))+' 项 · 分包 '+str(len(discovery.bundles))+' · 配置表 '+str(len(discovery.tables)))
                except Exception as error:
                    rel=unquote(urlsplit(current).path)[len(base_path):]
                    if rel in discovery.alternatives:enqueue('/@/'+discovery.alternatives[rel],current)
                    failed.append({'url':current,'error':str(error)[:180]})
            if exhausted:break
    if not downloaded:raise ValueError('H5 没有可下载文件，请检查链接与网络')
    return {'base':base,'downloaded':len(downloaded),'failed':failed,'complete':False,
        'excluded':sorted(discovery.excluded),'diagnostics':discovery.diagnostics,
        'note':'已追踪静态引用、Cocos 发布设置及全部可发现分包。以覆盖报告核对遗漏，未确认逐关运行及动态资源。'}

def expand_uuid(raw):
    raw=str(raw).split('@')[0]
    if len(raw)!=22:return raw
    alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    try:value=raw[:2]+''.join(f'{(alphabet.index(raw[i])<<6)|alphabet.index(raw[i+1]):03x}' for i in range(2,22,2))
    except ValueError:return raw
    return '-'.join([value[:8],value[8:12],value[12:16],value[16:20],value[20:]])

def scan(request):
    job=Path(request['jobDir']);job.mkdir(parents=True,exist_ok=True)
    def progress(message):dump(job/'progress.json',{'message':message})
    warnings=[];containers=[];maps={};rows=[];images=job/'images';images.mkdir(exist_ok=True)
    kind='folder';source=None;originSHA=None;sourcePath=request.get('path');web=None
    if request.get('url'):
        root=job/'h5';root.mkdir(exist_ok=True);kind='h5';web=h5_download(request['url'],root,progress)
    else:
        source=Path(sourcePath).expanduser().resolve(strict=True)
        if source.is_dir():root=source
        else:
            originSHA=digest(source);root=job/'source';root.mkdir(exist_ok=True)
            if source.suffix.lower() in ('.zip','.apk','.aab','.love','.jar'):
                kind=source.suffix[1:].lower();unzip(source,root)
            elif source.suffix.lower()=='.asar':
                kind='asar';extract_asar(source,root)
            elif source.suffix.lower()=='.pck':
                kind='pck';extract_pck(source,root)
            elif source.suffix.lower() in ('.assets','.bundle','.ab','.unity3d','.unityweb') or source.open('rb').read(8).startswith((b'UnityFS',b'UnityRaw',b'UnityWeb')):
                kind='unity';shutil.copy2(source,root/source.name)
                for sibling in source.parent.glob(source.name+'*'):
                    if sibling.is_file() and sibling!=source and sibling.stat().st_size<256*1024*1024:shutil.copy2(sibling,root/sibling.name)
            elif source.suffix.lower()=='.exe':
                kind='exe-derived';progress('正在静态识别 EXE 容器')
                try:unzip(source,root)
                except Exception:
                    raw=source.read_bytes() if source.stat().st_size<=512*1024*1024 else b''
                    start=raw.find(b'7z\xbc\xaf\x27\x1c')
                    if start>=0 and len(raw)>=start+32:
                        import py7zr
                        offset,length=struct.unpack('<QQ',raw[start+12:start+28]);end=start+32+offset+length
                        if end>len(raw):raise ValueError('内嵌 7z 范围无效')
                        with py7zr.SevenZipFile(io.BytesIO(raw[start:end]),'r') as z:
                            records=z.list();total=0
                            for item in records:
                                safe(item.filename);total+=item.uncompressed or 0
                                if getattr(item,'is_symlink',False) or total>SOURCE_LIMIT:raise ValueError('内嵌归档包含链接或超过 2 GB')
                            z.extractall(root)
                        warnings.append('已静态提取 EXE 内嵌 7z。导出为解包后的资源副本，需要原安装器构建工具重新生成 EXE。')
                    else:
                        extract_pe(source,root,warnings)
                warnings.append('EXE 未执行。原生程序和安装器的重签名、完整构建需对应工具链。')
            else:raise ValueError('支持目录、H5、ZIP、APK、AAB、ASAR、PCK、Unity 资源包和 EXE')
    inventory=list(files(root));preview={};bytesUsed=0;engines=[];unsupported=[]
    def engine(name,proof):
        if not any(e['name']==name for e in engines):engines.append({'name':name,'evidence':proof})
    def image(path,local,mapping,label=None):
        nonlocal bytesUsed
        try:
            if path.stat().st_size>IMAGE_LIMIT:raise ValueError('单图超过 32 MB')
            with Image.open(path) as img:
                width,height=img.size
                if width>8192 or height>8192 or width*height>20000000:raise ValueError('图片尺寸超过上限')
                fmt=(img.format or '').lower();fmt='jpg' if fmt=='jpeg' else fmt
                if fmt not in ('png','jpg','webp'):
                    dst=images/(hashlib.sha256(local.encode()).hexdigest()[:20]+'.png');img.convert('RGBA').save(dst)
                    mapping.update({'converted':fmt});path=dst;local='__converted__/'+dst.name;fmt='png'
            size=path.stat().st_size
            if len(rows)>=9000 or bytesUsed+size>LIMIT:raise ValueError('资源预览超过 9000 张或 160 MB，请选择子目录')
            row={'uid':str(uuid.uuid5(uuid.NAMESPACE_URL,local)),'label':label or local,'local':local,'paths':[local],
                'format':fmt,'frames':[],'source':mapping.get('engine') or (PurePosixPath(local).parent.as_posix() or '主目录'),'width':width,'height':height}
            mapping['imageSHA256']=digest(path);maps[local]=mapping;rows.append(row);preview[local]=str(path);bytesUsed+=size
        except Exception as error:unsupported.append({'path':local,'reason':str(error)[:180]})
    for index,(rel,path) in enumerate(inventory):
        if index%60==0:progress('正在扫描 '+str(index+1)+' / '+str(len(inventory))+' 个文件')
        ext=path.suffix.lower();name=path.name
        if name=='ProjectVersion.txt':engine('Unity',rel)
        if name=='project.godot':engine('Godot',rel)
        if ext=='.exml':engine('Egret',rel)
        if ext in ('.prefab','.fire'):engine('Cocos / Unity 候选',rel)
        if name=='AndroidManifest.xml':engine('Android',rel)
        if name=='app.asar':engine('Electron',rel)
        if ext=='.html':engine('H5',rel)
        if ext=='.uasset':engine('Unreal',rel)
        if ext in NATIVE_EXT:unsupported.append({'path':rel,'reason':'专用二进制资源暂未解码，需要对应引擎适配器'})
        if ext in IMAGE_EXT:image(path,rel,{'kind':'file','target':rel,'sourceSHA256':digest(path)})
        if ext in VIEW_EXT or name in ('project.json','package.json','project.godot','ProjectVersion.txt') or name.endswith('.res.json'):
            if path.stat().st_size<=IMAGE_LIMIT:preview[rel]=str(path)
        if ext in ('.asar','.pck'):
            folder=job/'containers'/hashlib.sha256(rel.encode()).hexdigest()[:12]
            try:
                (extract_asar if ext=='.asar' else extract_pck)(path,folder)
                engine('Electron' if ext=='.asar' else 'Godot',rel)
                containerSHA=digest(path)
                containers.append({'kind':ext[1:],'target':rel,'sourceSHA256':containerSHA,'root':str(folder)})
                for child,item in files(folder):
                    if item.suffix.lower() in IMAGE_EXT:
                        local='__containers__/'+hashlib.sha256(rel.encode()).hexdigest()[:12]+'/'+child
                        image(item,local,{'kind':ext[1:],'target':rel,'entry':child,'sourceSHA256':containerSHA,'engine':'Electron' if ext=='.asar' else 'Godot'},rel+' / '+child)
            except Exception as error:unsupported.append({'path':rel,'reason':str(error)[:180]})
        unityMagic=False
        if ext not in IMAGE_EXT and path.stat().st_size<256*1024*1024:
            with path.open('rb') as stream:unityMagic=stream.read(8).startswith((b'UnityFS',b'UnityRaw',b'UnityWeb'))
        if unityMagic or ext in ('.assets','.bundle','.ab','.unity3d','.unityweb') or name.startswith('sharedassets') and not name.endswith(('.resS','.resource')):
            engine('Unity',rel)
            try:
                if not find_spec('UnityPy'):raise ValueError('未安装 UnityPy')
                if path.stat().st_size>256*1024*1024:raise ValueError('单容器超过 256 MB，请拆分资源包')
                import UnityPy
                env=UnityPy.load(str(path));containerSHA=digest(path)
                for obj in env.objects:
                    if obj.type.name!='Texture2D':continue
                    texture=obj.parse_as_object();img=texture.image
                    local='__unity__/'+hashlib.sha256(rel.encode()).hexdigest()[:12]+'/'+str(obj.path_id)+'.png'
                    dst=images/(hashlib.sha256(local.encode()).hexdigest()[:20]+'.png');img.save(dst)
                    assetFile=str(obj.assets_file.name)
                    image(dst,local,{'kind':'unity','target':rel,'pathID':obj.path_id,'assetFile':assetFile,'sourceSHA256':containerSHA,'engine':'Unity'},str(getattr(texture,'m_Name','Texture2D'))+' / '+rel)
            except Exception as error:unsupported.append({'path':rel,'reason':'Unity 纹理读取失败 · '+str(error)[:160]})
    if kind in ('asar','pck'):
        for value in maps.values():
            value.update({'kind':'file','target':value['target']})
    if kind=='asar' or any(e['name']=='Electron' for e in engines):warnings.append('ASAR 可提取和重新封包。原应用若启用嵌入式 ASAR 完整性校验或签名，需要使用原构建工具更新校验与签名。')
    if not rows:warnings.append('没有可预览美术资源。请查看未解析清单，补充源资源或适配器。')
    entry=next((rel for rel,_ in inventory if rel=='index.html'),None) or next((rel for rel,_ in inventory if rel.endswith('/index.html')),None)
    result={'id':request['id'],'kind':kind,'root':str(root),'source':str(source) if source else None,'sourceSHA256':originSHA,
        'name':str(request.get('name') or (source.stem if source else urlsplit(request['url']).netloc))[:64],'entry':entry,'engines':engines,'maps':maps,'preview':preview,
        'warnings':warnings,'unresolved':unsupported,'web':web,'stats':{'files':len(inventory),'images':len(rows),'imageBytes':bytesUsed,'unresolved':len(unsupported)},
        'exportKind':kind,'runtimeVerified':False}
    # A recovered preview package and a complete published game are different inputs.
    # Inventory published manifests and tables for local folders as well as downloaded H5.
    from h5_discovery import Discovery, ANALYSIS_EXTS
    discovery=Discovery();analysis=job/'analysis';analysis.mkdir(exist_ok=True)
    for rel,path in inventory:
        if path.suffix.lower() not in ANALYSIS_EXTS or path.stat().st_size>IMAGE_LIMIT:continue
        try:discovery.consume(rel,path.read_bytes())
        except (ValueError,TypeError,KeyError,IndexError,RecursionError) as error:
            discovery.diagnostics.append({'path':rel,'reason':str(error)[:180]})
    if web:
        discovery.excluded.update(web.get('excluded',[]));discovery.diagnostics.extend(web.get('diagnostics',[]))
    details=discovery.report((rel for rel,_ in inventory),analysis)
    details['coverage']['downloadFailures']=web.get('failed',[]) if web else []
    if details['bundles']:
        engine('Cocos Creator',details['settings'][0] if details['settings'] else details['bundles'][0]['config'])
        names={path:record for record in details['assets'] for path in record.get('nativeFiles',[]) if record.get('path')}
        for row in rows:
            record=names.get(row['local'])
            if record:row.update({'label':record['path'],'source':'Cocos · '+record['bundle']})
    dump(analysis/'discovery.json',details)
    level_tables=[t for t in details['tables'] if t['classification']=='level-data']
    result['discovery']={'bundles':len(details['bundles']),'tables':details['tables'],
        'binaryDocuments':len(details['binaryDocuments']),
        'levelTables':len(level_tables),'levelRows':sum(t['rows'] for t in level_tables),
        'coverage':details['coverage'],'note':details['note']}
    if not details['bundles'] and any(name=='workstation.art.json' for name,_ in inventory):
        warnings.append('当前输入含工作台预览清单，但没有 Cocos 发布分包配置；无法从展示包推导完整关卡。请提供原 H5 链接或完整发布目录。')
    public={k:v for k,v in result.items() if k not in ('root','maps','preview','sourceSHA256')}
    manifest={'version':2,'kind':'local-assets','base':'','rows':rows,'elementGroups':[]}
    with ZipFile(job/'import.zip','w',ZIP_DEFLATED) as z:
        for rel,path in preview.items():z.write(path,rel)
        z.writestr('workstation.art.json',json.dumps(manifest,ensure_ascii=False))
        z.writestr('workstation.intake.json',json.dumps(public,ensure_ascii=False))
        z.writestr('workstation.discovery.json',json.dumps(details,ensure_ascii=False))
    if (job/'import.zip').stat().st_size>LIMIT:raise ValueError('工作台导入包超过 160 MB，请选择资源子目录')
    dump(job/'source.json',result);dump(job/'report.json',public);progress('解析完成')
    return public

def extract_pe(source,root,warnings):
    if not find_spec('pefile'):raise ValueError('未安装 pefile，无法读取 PE 资源')
    import pefile
    pe=pefile.PE(str(source),fast_load=True);pe.parse_data_directories(directories=[pefile.DIRECTORY_ENTRY['IMAGE_DIRECTORY_ENTRY_RESOURCE']])
    count=0
    def walk(node,parts):
        nonlocal count
        for item in getattr(node,'entries',[]):
            name=str(item.name or item.id);path=parts+[name]
            if hasattr(item,'directory'):walk(item.directory,path)
            elif hasattr(item,'data'):
                record=item.data.struct
                if record.Size>IMAGE_LIMIT:return
                data=pe.get_data(record.OffsetToData,record.Size)
                try:
                    if parts and parts[0]=='3' and not data.startswith(b'\x89PNG'):
                        width,height=struct.unpack('<ii',data[4:12]);data=struct.pack('<HHHBBBBHHII',0,1,1,min(abs(width),256)%256,min(abs(height)//2,256)%256,0,0,1,32,len(data),22)+data
                    img=Image.open(io.BytesIO(data));img.load();dst=root/('PE资源_'+'_'.join(path)+'.png');img.convert('RGBA').save(dst);count+=1
                except Exception:pass
    walk(getattr(pe,'DIRECTORY_ENTRY_RESOURCE',None),[]);pe.close()
    warnings.append('读取到 '+str(count)+' 项可解码 PE 图片资源，导出为美术资源补丁。EXE 资源段与签名尚未回写。')

def export(request):
    job=Path(request['jobDir']);source=json.loads((job/'source.json').read_bytes());root=Path(source['root'])
    if source['sourceSHA256'] and digest(source['source'])!=source['sourceSHA256']:raise ValueError('原始输入已变化，请重新解析后导出')
    patches={};plans=defaultdict(dict);maps=source['maps']
    with ZipFile(job/'patch.zip') as z:
        total=0
        for row in z.infolist():
            key=safe(row.filename);total+=row.file_size
            if key not in maps or row.file_size>IMAGE_LIMIT or total>LIMIT:raise ValueError('补丁包含未知素材或超过大小上限')
            data=z.read(row);mapping=maps[key];original=Path(source['preview'][key])
            with Image.open(original) as before,Image.open(io.BytesIO(data)) as after:
                after.load()
                if after.size!=before.size:raise ValueError('素材尺寸不符 · '+key)
                if after.format!=before.format:raise ValueError('素材格式不符 · '+key)
            target=root/mapping['target']
            if mapping['kind']=='file':
                if digest(target)!=mapping['sourceSHA256']:raise ValueError('原图已变化 · '+mapping['target'])
                if mapping.get('converted'):
                    with Image.open(io.BytesIO(data)) as img:
                        out=io.BytesIO();img=img.convert('RGB') if mapping['converted'] in ('jpg','jpeg','bmp') else img
                        img.save(out,format=mapping['converted'].upper());data=out.getvalue()
                patches[mapping['target']]=data
            else:plans[(mapping['kind'],mapping['target'])][key]=data
    if not patches and not plans:raise ValueError('没有可写回的素材修改')
    generated=job/'repacked';generated.mkdir(exist_ok=True)
    for (kind,name),items in plans.items():
        original=root/name
        if any(digest(original)!=maps[key]['sourceSHA256'] for key in items):raise ValueError('原容器已变化 · '+name)
        dst=generated/hashlib.sha256(name.encode()).hexdigest()
        if kind in ('asar','pck'):
            data={maps[key]['entry']:value for key,value in items.items()}
            (write_asar if kind=='asar' else write_pck)(original,dst,data)
            patches[name]=dst.read_bytes()
        elif kind=='unity':
            import UnityPy
            env=UnityPy.load(str(original));objects={(str(obj.assets_file.name),obj.path_id):obj for obj in env.objects}
            for key,data in items.items():
                mapping=maps[key];obj=objects[(mapping['assetFile'],mapping['pathID'])];texture=obj.parse_as_object()
                mipmaps=max(1,getattr(texture,'m_MipCount',None) or 1)
                texture.set_image(Image.open(io.BytesIO(data)),mipmap_count=mipmaps);texture.save()
            data=env.file.save();check=UnityPy.load(data)
            if not list(check.objects):raise ValueError('Unity 写回后未能重新解析')
            patches[name]=data
    artifact=job/'output.zip';unsigned=source['kind'] in ('apk','aab')
    if source['kind'] in ('asar','pck'):
        # Standalone container entries use the extracted relative resource path.
        out=job/('modified.'+source['kind'])
        (write_asar if source['kind']=='asar' else write_pck)(Path(source['source']),out,patches)
        with ZipFile(artifact,'w',ZIP_DEFLATED) as z:z.write(out,out.name)
    else:
        with ZipFile(artifact,'w',ZIP_DEFLATED) as z:
            for rel,path in files(root):
                if unsigned and re.match(r'^META-INF/.*\.(SF|RSA|DSA|EC|MF)$',rel,re.I):continue
                if rel in patches:z.writestr(rel,patches[rel])
                else:z.write(path,rel)
    output={'images':len(patches)+sum(len(v) for v in plans.values())-len(plans),'changedFiles':len(patches),'unsigned':unsigned,
        'kind':source['kind'],'artifact':str(artifact),'entry':source['entry'],'runtimeVerified':False}
    if source['entry'] and source['kind'] in ('folder','h5','zip','exe-derived'):
        preview=job/'preview';unzip(artifact,preview);output['previewRoot']=str(preview)
    if unsigned:
        package=job/('modified-unsigned.'+source['kind']);shutil.copy2(artifact,package);output['package']=str(package)
        output['note']='已重建未签名资源包，需要签名并在设备测试。'
    elif source['kind']=='exe-derived':output['note']='导出已解包资源副本，尚未重新构建 EXE。'
    else:output['note']='已按映射写回到导出副本，原始输入保留。运行效果需要对应引擎或程序验证。'
    dump(job/'export.json',output);return output

def main():
    request=json.load(sys.stdin)
    if request['action']=='status':
        return {'python':sys.version.split()[0],**{m:bool(find_spec(m)) for m in ['PIL','UnityPy','py7zr','pefile','requests','msgpack']}}
    if Image is None:raise RuntimeError('缺少 Pillow，请在项目目录运行 node setup-deps.cjs --project-dir .')
    if request['action']=='scan':return scan(request)
    if request['action']=='export':return export(request)
    raise ValueError('未知适配操作')

if __name__=='__main__':
    try:print(json.dumps({'ok':True,'result':main()},ensure_ascii=True))
    except Exception as error:print(json.dumps({'ok':False,'error':str(error)},ensure_ascii=True));sys.exit(1)
