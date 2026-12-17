"""Synthetic profile checks. These do not invoke Apple or require a certificate."""
from datetime import datetime, timezone, timedelta
import unittest
from sign import BUNDLE, TEAM, check_options, check_rights


class Signing(unittest.TestCase):
    def setUp(self):
        self.now = datetime.now(timezone.utc)
        self.options = dict(method='app-store-connect', destination='export', teamID=TEAM,
                            testFlightInternalTestingOnly=True, manageAppVersionAndBuildNumber=False,
                            provisioningProfiles={BUNDLE: 'distribution'})
        self.rights = {'application-identifier': TEAM + '.' + BUNDLE,
                       'com.apple.developer.team-identifier': TEAM, 'aps-environment': 'production',
                       'get-task-allow': False, 'beta-reports-active': True}
        self.profile = dict(TeamIdentifier=[TEAM], Entitlements=self.rights.copy(), Name='distribution',
                            UUID='synthetic', CreationDate=self.now-timedelta(days=1),
                            ExpirationDate=self.now+timedelta(days=1))

    def test_export(self):
        check_options(self.options)
        for k, v in [('destination', 'upload'), ('testFlightInternalTestingOnly', False),
                     ('manageAppVersionAndBuildNumber', True), ('method', 'development'),
                     ('teamID', 'other'), ('provisioningProfiles', {BUNDLE+'.staging': 'distribution'})]:
            with self.subTest(k=k), self.assertRaises(RuntimeError):
                check_options({**self.options, k:v})

    def test_permissions(self):
        check_rights(self.rights, self.profile, self.options, self.now)
        for k, v in [('get-task-allow', True), ('application-identifier', TEAM+'.'+BUNDLE+'.staging'),
                     ('keychain-access-groups', ['shared']), ('aps-environment', 'development'),
                     ('unexpected', True)]:
            with self.subTest(k=k), self.assertRaises(RuntimeError):
                check_rights({**self.rights, k:v}, self.profile, self.options, self.now)
        for k,v in [('ProvisionedDevices', []), ('ProvisionsAllDevices', True), ('ExpirationDate', self.now),
                    ('TeamIdentifier', ['other']), ('Name', 'other')]:
            with self.subTest(k=k), self.assertRaises(RuntimeError):
                check_rights(self.rights, {**self.profile,k:v}, self.options, self.now)


if __name__ == '__main__':
    unittest.main()
