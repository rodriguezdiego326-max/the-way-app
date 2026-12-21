"""Local safety tests; no SQL execution or database concurrency is claimed."""
import ast
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import run_lab

class HarnessSafety(unittest.TestCase):
    def test_drop_inherited_pg_credentials_and_config(self):
        with patch.dict(os.environ, {"PGHOST":"remote.invalid", "PGPASSWORD":"synthetic",
                                     "PGSERVICE":"remote", "PGOPTIONS":"synthetic",
                                     "pgport":"123", "KEEP":"yes"}, clear=True):
            self.assertEqual(run_lab.clean_env(), {"KEEP":"yes"})

    def test_missing_native_binaries_fails(self):
        with tempfile.TemporaryDirectory() as root:
            with self.assertRaisesRegex(RuntimeError,"initdb"):
                run_lab.find_bins(root)

    def test_socket_target_uses_fixed_lab_database(self):
        with tempfile.TemporaryDirectory() as root:
            lab=run_lab.Lab({k:"/local/test/"+k for k in run_lab.BINARIES},Path(root))
            self.assertEqual(lab.psql[lab.psql.index("-h")+1],str(Path(root)/"s"))
            self.assertEqual(lab.psql[lab.psql.index("-d")+1],"solapath_multilineage_lab")
            self.assertEqual(lab.psql[lab.psql.index("-U")+1],"postgres")
            self.assertIn("-X",lab.psql)
            self.assertIn("ON_ERROR_STOP=1",lab.psql)

    def test_json_literal_escapes_quote(self):
        p={"text":"synthetic'value"}
        quoted=run_lab.jlit(p)
        self.assertTrue(quoted.endswith("'::jsonb"))
        self.assertEqual(json.loads(quoted[1:-8].replace("''","'")),p)

    def test_database_guard_and_denied_public_access(self):
        s=(run_lab.ROOT/"operator.sql").read_text()
        self.assertIn("current_database() <> 'solapath_multilineage_lab'",s)
        self.assertIn("REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ml_lab FROM PUBLIC",s)
        self.assertIn("SECURITY INVOKER",s)
        self.assertNotIn("SECURITY DEFINER",s)

    def test_lock_and_postcondition_safety_markers(self):
        s=(run_lab.ROOT/"operator.sql").read_text()
        for marker in ["pg_try_advisory_xact_lock", "SHARE ROW EXCLUSIVE MODE NOWAIT",
                       "IN SHARE MODE NOWAIT", "isolation_not_read_committed",
                       "snapshot_changed","historical_changed","proof_freshness",
                       "postcondition_failed","release_authorized',false"]:
            self.assertIn(marker,s)

    def test_planned_case_count(self):
        root=ast.parse((run_lab.ROOT/"run_lab.py").read_text())
        method=next(n for n in ast.walk(root) if isinstance(n,ast.FunctionDef) and n.name=="tests")
        # Count static check registrations, multiplied by the literal loop lengths.
        def planned(nodes):
            total=0
            for n in nodes:
                if isinstance(n,ast.Expr) and isinstance(n.value,ast.Call) and isinstance(n.value.func,ast.Attribute) and n.value.func.attr=="check":
                    total+=1
                elif isinstance(n,ast.For) and isinstance(n.iter,(ast.Tuple,ast.List)):
                    total+=len(n.iter.elts)*planned(n.body)
            return total
        self.assertEqual(planned(method.body),56)

if __name__=="__main__":
    unittest.main()
