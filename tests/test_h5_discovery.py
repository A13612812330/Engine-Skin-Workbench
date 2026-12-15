"""Synthetic HTTP fixtures only; no game execution, remote site, or image generation."""
import http.server, importlib.util, io, json, struct, sys, tempfile, threading, unittest
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts/workbench'))
from h5_discovery import Discovery, decode_uuid, json_assets, ccon_document
spec = importlib.util.spec_from_file_location('intake_worker', ROOT/'scripts/workbench/intake-worker.py')
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

UUID = '1dz6li4UpFDpilj61ht635'
DECODED = '1dcfa962-e14a-450e-98a5-8fad61b7adf9'


def compiled(name, rows):
    return [1, 0, 0, [['cc.JsonAsset', ['_name', 'json'], 1]], [[0, 0, 1, 3]], [[0, name, rows]], 0, 0, [], [], []]


class DiscoveryTests(unittest.TestCase):
    def test_ccon_versions_native_dependencies_and_invalid_chunks(self):
        import msgpack
        document=compiled('levels',{'1':{'level':3}})
        for version,encoded in [(1,json.dumps(document).encode()),(2,msgpack.packb(document,use_bin_type=True))]:
            raw=b'CCON'+struct.pack('<III',version,16+len(encoded),len(encoded))+encoded
            self.assertEqual(ccon_document(raw),document)
            with self.assertRaises(ValueError):ccon_document(raw[:-1])
        d=Discovery()
        cfg={'name':'sound','importBase':'import','nativeBase':'native','uuids':[UUID],
             'paths':{'0':['music',0]},'types':['cc.AudioClip'],'packs':{},'extensionMap':{'.cconb':[0]},
             'versions':{'import':[0,'v'],'native':[0,'n']},'redirect':[],'hasPreloadScript':True}
        refs=d.consume('assets/sound/config.c.json',json.dumps(cfg).encode())
        imported=f'assets/sound/import/1d/{DECODED}.v.bin'
        self.assertIn('/@/'+imported,refs)
        self.assertIn('/@/assets/sound/index.c.js',refs)
        audio=[1,0,0,[['cc.AudioClip',['_name','_native'],1]],[[0,0,1,3]],[[0,'music','.mp3']],0,0,[],[],[]]
        encoded=msgpack.packb(audio,use_bin_type=True)
        refs=d.consume(imported,b'CCON'+struct.pack('<III',2,16+len(encoded),len(encoded))+encoded)
        self.assertIn(f'/@/assets/sound/native/1d/{DECODED}.n.mp3',refs)
        self.assertEqual(d.native_pending,{})
        cfg['types']=['cc.TTFFont'];cfg['extensionMap']={};cfg['versions']['import']=[0,'v']
        d=Discovery();d.consume('assets/sound/config.c.json',json.dumps(cfg).encode())
        font=[1,0,0,[['cc.TTFFont',['_native'],1]],[[0,0,2]],[[0,'font.ttf']],0,0,[],[],[]]
        refs=d.consume(f'assets/sound/import/1d/{DECODED}.v.json',json.dumps(font).encode())
        self.assertIn(f'/@/assets/sound/native/1d/{DECODED}.n/font.ttf',refs)

    def test_uuid_subasset_and_packed_json(self):
        self.assertEqual(decode_uuid(UUID+'@f9941'), DECODED+'@f9941')
        asset = compiled('levels', {'1': {'level': 7, 'round': 1}})
        packed = asset[:5] + [[asset[5:]]]
        self.assertEqual(list(json_assets(packed)), [('levels', {'1': {'level': 7, 'round': 1}})])
        self.assertEqual(list(json_assets({'level': 1})), [])

    def test_missing_resources_are_not_complete(self):
        d = Discovery()
        d.consume('src/settings.json', json.dumps({'assets': {'bundleVers': {'main': 'abc', 'missing': 'def'}}}).encode())
        with tempfile.TemporaryDirectory() as tmp:
            report = d.report([], Path(tmp))
        self.assertFalse(report['coverage']['manifestFilesComplete'])
        self.assertEqual(report['missingBundles'], ['main', 'missing'])
        self.assertFalse(report['coverage']['allGameContentComplete'])

    def test_local_h5_manifests_tables_images_and_originals(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp);site = tmp/'site';site.mkdir();game = site/'game';game.mkdir()
            def write(rel, data):
                target = game/rel;target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(data if isinstance(data, bytes) else json.dumps(data).encode())
            write('index.html', b'<script src="src/app.js"></script>')
            write('src/app.js', b'const settings="settings.v.json"; const outside="../../outside.json";')
            write('src/settings.v.json', {'assets': {'bundleVers': {'resources': 'cfg'}}})
            config = {'name': 'resources', 'importBase': 'import', 'nativeBase': 'native', 'deps': [],
                      'uuids': [UUID, UUID+'@f9941', 'aa000000-0000-0000-0000-000000000000', 'abpack'],
                      'paths': {'0': ['conf/ld_level_conf', 0], '2': ['texture', 1]},
                      'types': ['cc.JsonAsset', 'cc.ImageAsset'], 'packs': {'abpack': [1]},
                      'versions': {'import': [0, 'table', 2, 'image', 3, 'pack'], 'native': [2, 'native']},
                      'extensionMap': {}, 'redirect': []}
            write('assets/resources/config.cfg.json', config)
            write(f'assets/resources/import/1d/{DECODED}.table.json', compiled('ld_level_conf', {'1': {'level': 1, 'round': 1}, '2': {'level': 1, 'round': 2}, '3': {'level': 2, 'round': 1}}))
            write('assets/resources/import/ab/abpack.pack.json', {'type': 'cc.Texture2D', 'data': []})
            write('assets/resources/import/aa/aa000000-0000-0000-0000-000000000000.image.json', [1, 0, 0, ['cc.ImageAsset'], 0, [{'fmt': '0', 'w': 0, 'h': 0}, -1], [0], 0, [], [], []])
            out = io.BytesIO();Image.new('RGBA', (8, 8), 'red').save(out, format='PNG')
            write('assets/resources/native/aa/aa000000-0000-0000-0000-000000000000.native.png', out.getvalue())
            class Handler(http.server.SimpleHTTPRequestHandler):
                def __init__(self, *args, **kwargs):super().__init__(*args, directory=str(site), **kwargs)
                def log_message(self, *args):pass
            with http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
                thread = threading.Thread(target=server.serve_forever, daemon=True);thread.start()
                try:
                    result = worker.scan({'id': 'fixture', 'jobDir': str(tmp/'job'), 'url': f'http://127.0.0.1:{server.server_port}/game/index.html'})
                finally:server.shutdown();thread.join()
            self.assertEqual(result['stats']['images'], 1)
            self.assertEqual(result['discovery']['bundles'], 1)
            self.assertEqual(result['discovery']['levelTables'], 1)
            table = result['discovery']['tables'][0]
            self.assertEqual(table['rows'], 3)
            self.assertEqual(table['levelIds'], ['1', '2'])
            data = json.loads((tmp/'job/analysis'/table['file']).read_text())
            self.assertEqual(data['2']['round'], 2)
            coverage = result['discovery']['coverage']
            self.assertEqual(coverage['missingFiles'], [])
            self.assertEqual(coverage['unresolvedNative'], [])
            self.assertTrue(coverage['manifestFilesComplete'])
            self.assertTrue(any('outside.json' in s for s in coverage['excluded']))
            self.assertFalse(coverage['allGameContentComplete'])
            self.assertFalse(result['runtimeVerified'])
            self.assertEqual((game/'index.html').read_bytes(), b'<script src="src/app.js"></script>')


if __name__ == '__main__':unittest.main()
