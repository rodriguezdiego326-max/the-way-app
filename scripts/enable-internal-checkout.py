"""Enable the diagnostic only in the isolated, internal-TestFlight export workflow."""
from pathlib import Path
import os
import plistlib
import re

ROOT = Path(__file__).resolve().parent.parent
SOURCE = Path("ios/Sources/AppleSubscriptionsPlugin/AppleSubscriptionsPlugin.swift")
OFF = "private let internalCheckoutCompiled = false // INTERNAL_CHECKOUT_BUILD_MARKER"
ON = OFF.replace(" = false", " = true")
FLAG = "SolapathInternalCheckoutDiagnostic"

def assert_export():
    with (Path.home() / "export_options.plist").open("rb") as f:
        opts = plistlib.load(f)
    if opts.get("testFlightInternalTestingOnly") is not True or opts.get("method") not in ("app-store", "app-store-connect"):
        raise SystemExit("Internal-only App Store Connect export required")

def main():
    if os.environ.get("CM_BRANCH") != "codex/ios-build271-internal-checkout":
        raise SystemExit("Unexpected diagnostic branch")
    assert_export()
    manifest = (ROOT / "ios/App/CapApp-SPM/Package.swift").read_text()
    match = re.search(r'\.package\(name: "AppleSubscriptions", path: "([^"]+)"\)', manifest)
    if not match:
        raise SystemExit("Missing local AppleSubscriptions dependency")
    selected = (ROOT / "ios/App/CapApp-SPM" / match.group(1) / SOURCE).resolve()
    candidates = {(ROOT / "plugins/apple-subscriptions" / SOURCE).resolve(),
                  (ROOT / "node_modules/apple-subscriptions" / SOURCE).resolve()}
    if selected not in candidates:
        raise SystemExit("Unexpected native dependency path")
    source = selected.read_text()
    if source.count(OFF) != 1 or ON in source:
        raise SystemExit("Unexpected diagnostic marker")
    selected.write_text(source.replace(OFF, ON))
    info = ROOT / "ios/App/App/Info.plist"
    with info.open("rb") as f:
        metadata = plistlib.load(f)
    if FLAG in metadata:
        raise SystemExit("Unexpected existing internal diagnostic flag")
    metadata[FLAG] = True
    with info.open("wb") as f:
        plistlib.dump(metadata, f, sort_keys=False)
    print("Internal-only export options verified; diagnostic enabled in ephemeral native build.")

if __name__ == "__main__":
    main()
