"""Rehearse resource comparison on built assets without signing or contacting Apple."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import plistlib
import runpy
import shutil
import sys

checks = runpy.run_path(str(Path(__file__).with_name('verify-regular-ios.py')))
check = checks['verify']
require = checks['require']
bundle = checks['APP_ID']
offline = 'https://offline.invalid'


def run(web, scope):
    with TemporaryDirectory() as directory:
        app = Path(directory)/'App.app'
        public = app/'public'
        shutil.copytree(web, public)
        config = json.loads(Path('ios/App/App/capacitor.config.json').read_text())
        info = {'CFBundleDisplayName':'SOLAPATH', 'CFBundleIdentifier':bundle, 'CFBundleVersion':'99999',
                'CFBundleShortVersionString':'0.0.0', 'CFBundleSupportedPlatforms':['iPhoneOS']}
        def metadata(fields=None, settings=None):
            (app/'Info.plist').write_bytes(plistlib.dumps({**info,**(fields or {})}))
            (app/'capacitor.config.json').write_text(json.dumps({**config,**(settings or {})}))
        metadata()
        args = dict(web=web,app=app,scope=scope,version='0.0.0',build='99999',origin=offline,rehearsal=True)
        passed = check(**args)
        print(json.dumps(passed))
        failures = []
        def reject(name, reason, **changes):
            try:
                check(**{**args,**changes})
            except ValueError as exc:
                require(reason in str(exc), 'Unexpected rejection for '+name+': '+str(exc))
                failures.append(name)
                return
            raise AssertionError('Accepted '+name)
        reject('offline app in release check','customer origin',rehearsal=False)
        reject('wrong download','export configuration',scope='v3' if scope=='v9' else 'v9')
        reject('self comparison','independent reference',web=public)
        reject('old build','identity',build='363')
        for flag in checks['TEST_FLAGS']:
            metadata({flag:True})
            reject(flag,'checkout setting')
        metadata({'CFBundleIdentifier':bundle+'.staging'})
        reject('staging bundle','identity')
        metadata(settings={'server':{'url':offline}})
        reject('remote content','bridge')
        metadata(settings={'packageClassList':[]})
        reject('missing StoreKit','bridge')
        metadata()
        extra = public/'cordova.js'
        extra.write_bytes(b'')
        require(check(**args)==passed, 'Unexpected stub effect')
        extra.write_bytes(b'changed')
        reject('unexpected script','packaged resources')
        extra.unlink()
        extra.symlink_to(web.resolve()/'index.html')
        reject('linked script','Linked web resource')
        extra.unlink()
        asset = next((public/'bible').rglob('*.json'))
        asset.write_bytes(b'{}')
        reject('changed chapter','packaged resources')
        asset.unlink()
        reject('missing chapter','packaged resources')
        print('PASS',scope,len(failures),'incorrect packages rejected')


if __name__=='__main__':
    require(len(sys.argv)==3,'Provide fresh v3 and v9 build directories')
    for mode,path in zip(('v3','v9'),sys.argv[1:]):
        run(Path(path),mode)
