"""Exact signed IPA verification, no upload or assignment authority."""
import json,hashlib,plistlib,subprocess,sys,tempfile,zipfile
from datetime import datetime,timezone
from pathlib import Path
from identity import BUNDLE,TEAM,CERT,PRIVACY,FORBIDDEN,options,identity,require
from package import ROOT,OUT,source,verify,SHA
OUT_EVIDENCE=ROOT/'out/integrated-physical-signing-evidence'
def load(name):return json.loads((OUT/name).read_text())
def app_paths(app):
    require(not any((app/x).exists() for x in ('PlugIns','Watch','AppClips','Extensions','XPCServices')),"additional app target")
    require(not any(p.is_symlink() for p in app.rglob('*')),"unexpected link")
    require(not any(p.suffix in ('.app','.appex','.xpc') for p in app.rglob('*')),"additional embedded executable target")
def executable_inventory(app):
    # SwiftPM dependencies are part of the verified compile. Reject any new embedded
    # code paths, except signing-calculated CodeResources/profile and Swift stdlib
    # copies only when present in the original unsigned app.
    items=[]
    for p in app.rglob('*'):
        if p.is_file():
            with p.open('rb') as f:magic=f.read(4)
            if magic in (bytes.fromhex(x) for x in ('cffaedfe','feedfacf','cafebabe','bebafeca','cafebabf','bfbafeca','cefaedfe','feedface')):
                items.append(str(p.relative_to(app)))
    return sorted(items)
def verify_ipa(ipa, unsigned_app):
    opts=plistlib.loads((Path.home()/'export_options.plist').read_bytes())
    options(opts)
    manifest=load('physical-manifest.json')
    ios=load('physical-iphoneos-compile.json')
    sim=load('physical-iphonesimulator-compile.json')
    refused=load('physical-simulator-blocked.json')
    binding=load('www/physical-binding.json')
    require(refused==dict(sourceCommit=source,buildNumber=6,simulator=True,status='ALL_PHYSICAL_PHASES_REJECTED',physicalQualified=False,signingEligible=False,releaseReady=False),"simulator must refuse physical phases")
    require(ios['compiledResourceHashes']==sim['compiledResourceHashes'] and ios['sourceCommit']==sim['sourceCommit']==manifest['sourceCommit']==binding['sourceCommit']==source,"compile or source mismatch")
    require(SHA(unsigned_app/'App')==ios['executableSha256'],"unsigned executable altered")
    require(SHA(OUT/'www/physical-binding.json')==manifest['generatedModuleManifestSha256'],"module binding mismatch")
    app_paths(unsigned_app)
    with zipfile.ZipFile(ipa) as z:
        names=z.namelist()
        require(len(names)==len(set(names)) and all(not n.startswith('/') and '..' not in Path(n).parts for n in names),"unsafe IPA archive")
        require(len({n.split('/')[1] for n in names if n.startswith('Payload/') and len(n.split('/'))>2})==1,"unexpected payload")
        require(not any((i.external_attr>>16)&0o170000==0o120000 for i in z.infolist()),"unexpected IPA link")
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['unzip','-q',str(ipa),'-d',d],check=True)
        app,=(Path(d)/'Payload').glob('*.app')
        app_paths(app)
        # Re-run the exact unsigned resource check against signed iPhoneOS content.
        comp=verify(app,'iphoneos',signed=True)
        require(comp['compiledResourceHashes']==ios['compiledResourceHashes'] and comp['configSha256']==ios['configSha256'],"signed resources mismatch")
        require(executable_inventory(app)==executable_inventory(unsigned_app),"embedded executable inventory changed")
        require(plistlib.loads((app/'PrivacyInfo.xcprivacy').read_bytes())==PRIVACY,"incorrect privacy declaration")
        require(SHA(app/'PrivacyInfo.xcprivacy')==SHA(unsigned_app/'PrivacyInfo.xcprivacy'),"privacy resource changed")
        exe=app/'App'
        require('arm64' in subprocess.check_output(['file',str(exe)],text=True),"wrong signed architecture")
        require(source.encode() in exe.read_bytes(),"generated native source identity missing")
        subprocess.run(['codesign','--verify','--deep','--strict',str(app)],check=True,capture_output=True)
        rights=plistlib.loads(subprocess.check_output(['codesign','-d','--entitlements',':-',str(app)],stderr=subprocess.DEVNULL))
        profile=plistlib.loads(subprocess.check_output(['security','cms','-D','-i',str(app/'embedded.mobileprovision')]))
        identity(plistlib.loads((app/'Info.plist').read_bytes()),rights,profile,opts,datetime.now(timezone.utc))
        subprocess.run(['codesign','--verify','--strict','-R',f'=anchor apple generic and certificate leaf[subject.OU] = "{TEAM}"',str(app)],check=True,capture_output=True)
        with tempfile.TemporaryDirectory() as certdir:
            subprocess.run(['codesign','-d','--extract-certificates',str(app)],cwd=certdir,check=True,capture_output=True)
            leaf=(Path(certdir)/'codesign0').read_bytes()
        require(hashlib.sha256(leaf).hexdigest()==CERT and profile.get('DeveloperCertificates')==[leaf],"distribution certificate changed")
        subprocess.run(['openssl','x509','-inform','DER','-noout','-checkend','0'],input=leaf,check=True,capture_output=True)
        receipt=dict(status='INTEGRATED_FIXTURE_SIGNED_INTERNAL_ONLY',sourceCommit=source,qualifiedUnsignedSource='50736f9e38a56689a3c4a9f6c9376be67cb54a66',
          buildNumber=6,version='1.0',bundleId=BUNDLE,teamId=TEAM,certSha256=CERT,ipaSha256=SHA(ipa),signedExecutableSha256=SHA(exe),
          signedInternalOnly=True,privacyManifestVerified=True,existingDistributionCertificateMatched=True,signedResourcesMatchUnsigned=True,
          candidateOnly=True,physicalQualification=False,releaseReady=False,realProviderCalls=0,
          manifest=manifest,moduleBinding=binding,deviceCompile=ios,simulatorCompile=sim,simulatorRefusal=refused,speech=load('speech.json'))
    (OUT_EVIDENCE/'signed.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(json.dumps(receipt,separators=(',',':')))
if __name__=='__main__':
    if sys.argv[1:]==['options']:options(plistlib.loads((Path.home()/'export_options.plist').read_bytes()))
    else:
        _,mode,ipa,app=sys.argv
        require(mode=='verify',"unknown signing verification mode")
        verify_ipa(Path(ipa),Path(app))
