"""Bounded, data-only discovery of published Cocos bundles and JsonAsset tables.

No target JavaScript is evaluated. Published data is evidence, never instructions.
Format references: cocos-engine v3.8.7 asset-manager/config.ts, url-transformer.ts,
image-asset.ts and serialization/deserialize.ts (MIT; independent implementation).
"""
from pathlib import PurePosixPath
from urllib.parse import urljoin, urlsplit, unquote
import hashlib, json, re, struct

IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.pvr', '.pkm', '.astc']
TEXT_EXTS = {'.html', '.htm', '.js', '.mjs', '.css', '.json', '.atlas', '.fnt', '.xml', '.manifest'}
ANALYSIS_EXTS = TEXT_EXTS | {'.bin', '.cconb'}
LITERAL = re.compile(r'''["']([^"'\s<>]{1,600}\.(?:html|js|mjs|css|json|png|jpg|jpeg|webp|wasm|bin|data|unityweb|bundle|atlas|mp3|ogg|wav|mp4|ttf|woff2?|fnt|xml|plist|pvr|ktx|cconb)(?:\?[^"'\s<>]*)?)["']''', re.I)


def decode_uuid(value):
    raw, sep, suffix = str(value).partition('@')
    if len(raw) == 22:
        alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
        try:
            text = raw[:2] + ''.join(f'{(alphabet.index(raw[i]) << 6) | alphabet.index(raw[i+1]):03x}' for i in range(2, 22, 2))
            raw = '-'.join([text[:8], text[8:12], text[12:16], text[16:20], text[20:]])
        except ValueError:
            pass
    return raw + (sep + suffix if sep else '')


def strings(value):
    """Iterative traversal: serialized input cannot exhaust the Python call stack."""
    stack = [value]
    while stack:
        item = stack.pop()
        if isinstance(item, str):
            yield item
        elif isinstance(item, dict):
            stack.extend(item.values())
        elif isinstance(item, list):
            stack.extend(item)


def compiled_sections(data):
    if not isinstance(data, list) or not data or data[0] != 1:
        return []
    if len(data) == 11:
        return [data]
    if len(data) == 6 and isinstance(data[5], list):
        return [data[:5] + part for part in data[5] if isinstance(part, list) and len(part) == 6]
    return []


def ccon_document(raw):
    if len(raw) < 16 or raw[:4] != b'CCON':
        raise ValueError('不是支持的 CCON 容器')
    magic, version, size, length = struct.unpack('<IIII', raw[:16])
    if size != len(raw) or length > size-16:
        raise ValueError('CCON 长度无效')
    document = raw[16:16+length]
    position = 16+length
    while position < size:
        position = (position+7)//8*8
        if position+4 > size:raise ValueError('CCON 数据块头越界')
        length = struct.unpack_from('<I',raw,position)[0];position += 4+length
        if position > size:raise ValueError('CCON 数据块越界')
    if version == 1:
        return json.loads(document)
    if version == 2:
        try:import msgpack
        except ImportError:raise ValueError('CCON v2 需要 msgpack，请运行依赖安装')
        return msgpack.unpackb(document, raw=False, strict_map_key=True, max_array_len=1000000,
                               max_map_len=100000, max_str_len=32*1024*1024, max_bin_len=32*1024*1024)
    raise ValueError('未支持的 CCON 版本 '+str(version))


def compiled_objects(data):
    for section in compiled_sections(data):
        classes, masks, instances = section[3:6]
        if not isinstance(classes,list) or not isinstance(masks,list) or not isinstance(instances,list):continue
        for entry in instances:
            try:
                if not isinstance(entry,list) or not entry or not isinstance(entry[0],int) or entry[0]<0:continue
                mask=masks[entry[0]];cls=classes[mask[0]]
                if not isinstance(cls,list) or not isinstance(cls[1],list):continue
                values={cls[1][key]:entry[i+1] for i,key in enumerate(mask[1:-1]) if isinstance(key,int) and key>=0}
                yield cls[0],values
            except (IndexError,KeyError,TypeError):continue


def json_assets(data):
    """Read declared cc.JsonAsset fields, without constructing engine classes."""
    for kind,values in compiled_objects(data):
        if kind=='cc.JsonAsset' and isinstance(values.get('json'),(dict,list)):
            yield values.get('_name','JsonAsset'),values['json']
    # Creator 2.x / uncompiled JSON serialization.
    for entry in data if isinstance(data, list) else [data]:
        if isinstance(entry, dict) and entry.get('__type__') == 'cc.JsonAsset' and isinstance(entry.get('json'), (dict, list)):
            yield entry.get('_name', 'JsonAsset'), entry['json']


def image_extensions(data):
    extensions = []
    sections = compiled_sections(data)
    for section in sections:
        if section[3] != ['cc.ImageAsset'] or not isinstance(section[5], list) or not section[5]:
            continue
        value = section[5][0]
        fmt = value.get('fmt') if isinstance(value, dict) else value
        if not isinstance(fmt, str):
            continue
        for item in fmt.split('_'):
            item = item.split('@')[0]
            ext = IMAGE_EXTS[int(item)] if item.isdigit() and int(item) < len(IMAGE_EXTS) else item
            if ext in IMAGE_EXTS and ext not in extensions:
                extensions.append(ext)
    return extensions


def native_extensions(data):
    extensions=image_extensions(data)
    for kind,values in compiled_objects(data):
        native=values.get('_native')
        if isinstance(native,str):
            ext=PurePosixPath('asset'+native if native.startswith('.') else native).suffix.lower()
            if re.fullmatch(r'\.[a-z0-9]{1,8}',ext) and ext not in extensions:extensions.append(ext)
    return extensions


class Discovery:
    def __init__(self):
        self.bundles = {}
        self.imports = {}
        self.expected = set()
        self.settings = []
        self.declared_bundles = set()
        self.tables = []
        self.records = []
        self.native_pending = {}
        self.excluded = set()
        self.diagnostics = []
        self.alternatives = {}
        self.binary_documents = []

    def consume(self, rel, raw):
        """Return references relative to rel, or root-relative references prefixed /@/."""
        extension=PurePosixPath(rel).suffix.lower()
        if extension not in ANALYSIS_EXTS:
            return []
        if extension in {'.bin','.cconb'}:
            if raw[:4]!=b'CCON':return []
            data=ccon_document(raw);self.binary_documents.append(rel);refs=[]
        else:
            text = raw.decode('utf8', 'replace')
            refs = [m.group(1) for m in LITERAL.finditer(text)]
            refs += [m.group(1) for m in re.finditer(r'url\(\s*["\']?([^\s\)"\']+)', text)]
            try:data = json.loads(text)
            except (ValueError, RecursionError):return refs
        if isinstance(data, dict):
            imports = data.get('imports')
            if isinstance(imports, dict):
                refs.extend(v for v in imports.values() if isinstance(v, str) and (v.startswith(('.', '/')) or '://' in v))
            assets = data.get('assets')
            if isinstance(assets, dict) and isinstance(assets.get('bundleVers'), dict):
                self.settings.append(rel)
                server = assets.get('server', '')
                remote = assets.get('remoteBundles', [])
                for name, version in assets['bundleVers'].items():
                    if not re.fullmatch(r'[\w.-]+', name) or not re.fullmatch(r'[\w-]*', str(version)):
                        continue
                    self.declared_bundles.add(name)
                    filename = 'config' + ('.'+str(version) if version else '') + '.json'
                    if name in remote:
                        if server:
                            refs.append(urljoin(server.rstrip('/')+'/', 'remote/'+name+'/'+filename))
                        else:
                            self.excluded.add('remote bundle: '+name)
                    else:
                        ref = 'assets/'+name+'/'+filename
                        self.expected.add(ref)
                        refs.append('/@/'+ref)
            if all(k in data for k in ('uuids', 'paths', 'types', 'importBase')):
                refs.extend(self.bundle(rel, data))
        declared = self.imports.get(rel, [])
        sections=compiled_sections(data)
        for record in declared:
            index=record.get('packIndex',0)
            extensions=native_extensions(sections[index]) if index<len(sections) else []
            if record.get('nativeStem') and extensions:
                for ext in extensions:
                    native = record['nativeStem'] + ext
                    if ext=='.ttf':
                        filename=next((fields.get('_native') for _,fields in compiled_objects(sections[index]) if isinstance(fields.get('_native'),str) and fields['_native'].endswith('.ttf')),None)
                        if not filename or '/' in filename or '\\' in filename:continue
                        native=record['nativeStem']+'/'+filename
                    self.expected.add(native)
                    record.setdefault('nativeFiles', []).append(native)
                    refs.append('/@/'+native)
                self.native_pending.pop(record['bundle']+':'+record['uuid'], None)
        for name, payload in json_assets(data):
            self.tables.append({'name': name, 'source': rel, 'payload': payload,
                                'bundle': declared[0]['bundle'] if declared else self.bundle_name(rel)})
        # Engine-neutral published JSON tables: preserve data rather than guessing an engine.
        if not declared and not compiled_sections(data) and isinstance(data,(dict,list)) and re.search(r'(?:^|[/_.-])(?:levels?|stages?|关卡)(?:[/_.-]|$)',rel,re.I):
            self.tables.append({'name':PurePosixPath(rel).stem,'source':rel,'payload':data,'bundle':self.bundle_name(rel)})
        return refs

    @staticmethod
    def bundle_name(rel):
        match = re.search(r'(?:^|/)assets/([^/]+)/', rel)
        return match.group(1) if match else ''

    def bundle(self, rel, cfg):
        if rel in self.bundles:
            return []
        root = str(PurePosixPath(rel).parent)
        name = cfg.get('name') or self.bundle_name(rel)
        uuids = cfg.get('uuids', [])
        def uid(key):
            if isinstance(key, int) and 0 <= key < len(uuids):
                key = uuids[key]
            return decode_uuid(key)
        def versions(kind):
            values = cfg.get('versions', {}).get(kind, [])
            return {uid(values[i]): str(values[i+1]) for i in range(0, len(values)-1, 2)}
        import_versions, native_versions = versions('import'), versions('native')
        types = cfg.get('types', [])
        extension_map = {uid(key): ext for ext, keys in cfg.get('extensionMap', {}).items() for key in keys}
        redirected = {uid(key) for key in cfg.get('redirect', [])[::2]}
        packs = {str(key): [uid(k) for k in members] for key, members in cfg.get('packs', {}).items()}
        packed = {member: key for key, members in packs.items() for member in members}
        paths = {}
        for key, entry in cfg.get('paths', {}).items():
            resolved = uid(int(key)) if str(key).isdigit() and not cfg.get('debug') else uid(key)
            if not isinstance(entry, list) or len(entry) < 2:
                continue
            kind = types[entry[1]] if isinstance(entry[1], int) and 0 <= entry[1] < len(types) else str(entry[1])
            paths[resolved] = (entry[0], kind)
        self.bundles[rel] = {'name': name, 'config': rel, 'resources': len(uuids), 'paths': len(paths),
                             'packs': len(packs), 'dependencies': cfg.get('deps', []), 'scenes': list(cfg.get('scenes', {}))}
        refs = []
        if cfg.get('hasPreloadScript'):
            match = re.fullmatch(r'config(?:\.([\w-]+))?\.json', PurePosixPath(rel).name)
            if match:
                script = root+'/index'+('.'+match.group(1) if match.group(1) else '')+'.js'
                self.expected.add(script)
                refs.append('/@/'+script)
        def file_path(folder, identifier, version, ext):
            return root+'/'+folder.strip('/')+'/'+identifier[:2]+'/'+identifier+('.'+version if version else '')+ext
        for identifier in (uid(i) for i in range(len(uuids))):
            if identifier in packs or identifier in redirected:
                continue
            path, kind = paths.get(identifier, ('', ''))
            record = {'bundle': name, 'uuid': identifier, 'path': path, 'type': kind}
            pack = packed.get(identifier)
            import_id = pack or identifier
            members = packs.get(import_id, [identifier])
            ext = '.bin' if pack and members and extension_map.get(members[0]) == '.cconb' else extension_map.get(import_id, '.json')
            target = file_path(cfg.get('importBase') or 'import', import_id, import_versions.get(import_id, ''), ext)
            if ext=='.cconb':
                alternate=target;target=target[:-6]+'.bin';self.alternatives[target]=alternate
            record['import'] = target
            if pack:record['packIndex']=members.index(identifier)
            if identifier in native_versions:
                record['nativeStem'] = file_path(cfg.get('nativeBase') or 'native', identifier.split('@')[0], native_versions[identifier], '')
                self.native_pending[name+':'+identifier] = {'bundle': name, 'uuid': identifier, 'path': path,
                                                           'reason': '原生扩展名需从序列化资源确认'}
            self.imports.setdefault(target, []).append(record)
            if target in self.alternatives:self.imports.setdefault(self.alternatives[target],[]).append(record)
            self.records.append(record)
            self.expected.add(target)
            refs.append('/@/'+target)
        return list(dict.fromkeys(refs))

    def report(self, available, analysis_dir):
        available = set(available)
        tables = []
        for table in self.tables:
            payload = table['payload']
            key = hashlib.sha256((table['source']+'\0'+table['name']).encode()).hexdigest()[:20]
            filename = 'tables/'+key+'.json'
            target = analysis_dir/filename
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(json.dumps(payload, ensure_ascii=False), encoding='utf8')
            rows = list(payload.values()) if isinstance(payload, dict) else payload
            rows = [r for r in rows if isinstance(r, dict)]
            level_key = next((key for key in ('level', 'levelId', 'level_id', 'stage', 'stageId') if any(key in r for r in rows)), None)
            levels = sorted({str(r[level_key]) for r in rows if level_key and level_key in r}, key=lambda s:(not s.isdigit(), int(s) if s.isdigit() else s))
            tables.append({k:v for k,v in table.items() if k != 'payload'} | {
                'rows': len(payload), 'fields': list(dict.fromkeys(k for r in rows[:100] for k in r))[:80],
                'levelField': level_key, 'levelIds': levels, 'file': filename,
                'classification': 'level-data' if level_key and re.search(r'gamelevel|(?:^|[/_-])levels?(?:[/_.-]|$)|stage[_-]?conf', table['name']+'/'+table['source'], re.I) else 'configuration',
                'assetRelationships': 'unverified'})
        missing = sorted(path for path in self.expected-available if self.alternatives.get(path) not in available)
        available_count=len(self.expected)-len(missing)
        declared = sorted(self.declared_bundles)
        found = {b['name'] for b in self.bundles.values()}
        return {'version': 1, 'method': 'static-manifest', 'settings': self.settings,
                'bundles': list(self.bundles.values()), 'declaredBundles': declared,
                'missingBundles': sorted(set(declared)-found), 'assets': self.records, 'tables': tables,
                'binaryDocuments':self.binary_documents,
                'coverage': {'expectedFiles': len(self.expected), 'availableFiles': available_count,
                             'missingBundles': sorted(set(declared)-found),
                             'missingFiles': missing, 'unresolvedNative': list(self.native_pending.values()),
                             'excluded': sorted(self.excluded), 'diagnostics': self.diagnostics,
                             'manifestFilesComplete': bool(self.expected) and not missing and not (set(declared)-found),
                             'allGameContentComplete': False, 'runtimeVerified': False},
                'note': '关卡配置已读取不等于逐关运行或还原画面；动态资源、服务端数据和关卡到素材的代码关系仍需验证。'}
