"""Pure exact fixture distribution identity checks, independent from execution."""
from datetime import datetime, timezone
BUNDLE='org.solapath.fixture.audioprotection'
TEAM='7WQC9DJXPS'
PROFILE='SOLAPATH Protection Fixture App Store'
CERT='2e902ea4eb6e1ac1d492c48328d1d7613133ac9ac214e3e50f587a77fbaa9df1'
APP_ID=TEAM+'.'+BUNDLE
PRIVACY={"NSPrivacyTracking":False,"NSPrivacyTrackingDomains":[],"NSPrivacyCollectedDataTypes":[],
 "NSPrivacyAccessedAPITypes":[{"NSPrivacyAccessedAPIType":"NSPrivacyAccessedAPICategoryFileTimestamp","NSPrivacyAccessedAPITypeReasons":["C617.1"]}]}
FORBIDDEN={"NSMicrophoneUsageDescription","NSCameraUsageDescription","NSLocalNetworkUsageDescription","NSSpeechRecognitionUsageDescription","NSLocationWhenInUseUsageDescription","NSBonjourServices",
 "NSAppTransportSecurity","UIBackgroundModes","CFBundleURLTypes","UIFileSharingEnabled","LSSupportsOpeningDocumentsInPlace"}
def require(ok,reason):
    if not ok:raise ValueError(reason)
def utc(value):
    require(isinstance(value,datetime),"profile validity missing")
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
def options(opts):
    p=opts.get('provisioningProfiles')
    require(opts.get('testFlightInternalTestingOnly') is True and opts.get('method') in ('app-store','app-store-connect') and opts.get('destination')=='export' and opts.get('manageAppVersionAndBuildNumber') is False and opts.get('teamID')==TEAM and isinstance(p,dict) and set(p)=={BUNDLE} and isinstance(p[BUNDLE],str) and p[BUNDLE],"invalid internal only export options")
def identity(info,rights,profile,opts,now):
    options(opts)
    require(info.get('CFBundleIdentifier')==BUNDLE and info.get('CFBundleExecutable')=='App' and info.get('CFBundleVersion')=='6' and info.get('CFBundleShortVersionString')=='1.0' and info.get('CFBundleDisplayName')=='SOLAPATH Protection Fixture' and info.get('CFBundleSupportedPlatforms')==['iPhoneOS'] and info.get('CFBundlePackageType')=='APPL' and info.get('CAPACITOR_DEBUG') is False and info.get('ITSAppUsesNonExemptEncryption') is False and not FORBIDDEN.intersection(info),"wrong signed fixture identity")
    require(set(rights)<={'application-identifier','com.apple.developer.team-identifier','get-task-allow','beta-reports-active','keychain-access-groups'} and rights.get('application-identifier')==APP_ID and rights.get('com.apple.developer.team-identifier')==TEAM and rights.get('get-task-allow',False) is False and rights.get('keychain-access-groups',[APP_ID])==[APP_ID],"unexpected entitlements")
    e=profile.get('Entitlements',{})
    require(profile.get('TeamIdentifier')==[TEAM] and profile.get('Name')==PROFILE and opts['provisioningProfiles'][BUNDLE] in (profile.get('UUID'),profile.get('Name')) and e.get('application-identifier')==APP_ID and e.get('com.apple.developer.team-identifier')==TEAM and e.get('get-task-allow') is False and e.get('beta-reports-active') is True and 'ProvisionedDevices' not in profile and not profile.get('ProvisionsAllDevices') and utc(profile.get('CreationDate'))<=now<utc(profile.get('ExpirationDate')),"wrong distribution profile")
