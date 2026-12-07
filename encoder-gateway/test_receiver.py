import os
import subprocess
import tempfile
import unittest
from pathlib import Path
import gateway as gw
from railway_receiver import checked_files, initialize_route

CHURCH="11111111-1111-4111-8111-111111111111"
HOST="fixture.rtmp.livekit.cloud"
TARGET="rtmps://"+HOST+"/live/private-fixture"

class ReceiverTests(unittest.TestCase):
    def test_live_state_persists_and_refuses_upstream_change(self):
        old=gw.TARGET_HOST
        gw.TARGET_HOST=HOST
        try:
            with tempfile.TemporaryDirectory() as d:
                root=Path(d)
                registry,pepper=initialize_route(root,CHURCH,TARGET,gw)
                before=pepper.read_bytes()
                self.assertEqual(initialize_route(root,CHURCH,"",gw),(registry,pepper))
                self.assertEqual(pepper.read_bytes(),before)
                self.assertEqual(registry.stat().st_mode&0o777,0o600)
                self.assertNotIn("key_digest",registry.read_text())
                with self.assertRaises(ValueError):
                    initialize_route(root,CHURCH,TARGET+"changed",gw)
                with self.assertRaises(ValueError):
                    initialize_route(root,"22222222-2222-4222-8222-222222222222","",gw)
        finally:
            gw.TARGET_HOST=old

    def test_self_signed_certificate_rejected_even_with_matching_hostname(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            cert,key=root/"fixture.crt",root/"fixture.key"
            subprocess.run(["openssl","req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=encoder.example.com","-addext","subjectAltName=DNS:encoder.example.com","-keyout",str(key),"-out",str(cert)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            out=root/"out"
            out.mkdir(mode=0o700)
            with self.assertRaises(subprocess.CalledProcessError):
                checked_files(cert.read_bytes(),key.read_bytes(),"encoder.example.com",out)

class PrivateCertificatePreflightTests(unittest.TestCase):
    def test_missing_or_bad_certificate_does_not_fallback_to_temporary_cert(self):
        from unittest.mock import patch
        from railway_staging import certificate_mode
        with tempfile.TemporaryDirectory() as d:
            with patch.dict(os.environ,{"GATEWAY_STAGING_VERIFY_TLS":"1","GATEWAY_TLS_CERT_B64":"not valid","GATEWAY_TLS_KEY_B64":"not valid"},clear=True):
                with self.assertRaises(Exception):
                    certificate_mode(Path(d))
                self.assertFalse((Path(d)/"server.crt").exists())
    def test_disabled_mode_does_not_forward_saved_secrets(self):
        from unittest.mock import patch
        from railway_staging import certificate_mode
        with tempfile.TemporaryDirectory() as d:
            with patch.dict(os.environ,{"GATEWAY_STAGING_VERIFY_TLS":"0","GATEWAY_TLS_CERT_B64":"fixture","GATEWAY_TLS_KEY_B64":"fixture"},clear=True):
                cert,key,host,trusted=certificate_mode(Path(d))
                self.assertEqual(host,"localhost")
                self.assertFalse(trusted)
                self.assertTrue(cert.exists() and key.exists())
                self.assertNotIn("GATEWAY_TLS_CERT_B64",os.environ)
                self.assertNotIn("GATEWAY_TLS_KEY_B64",os.environ)
