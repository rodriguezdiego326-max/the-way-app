"""Allocate an iOS build number using the existing Codemagic Apple integration."""
import json
import os
from pathlib import Path
import re
import subprocess

def positive_number(value):
    if not re.fullmatch(r"[1-9][0-9]*", str(value).strip()):
        raise ValueError("Expected a positive integer build number")
    return int(str(value).strip())

def app_id(payload, bundle):
    if isinstance(payload, dict):
        payload = payload.get("data")
    if not isinstance(payload, list):
        raise ValueError("Unexpected Apple app lookup response")
    matches = [x["id"] for x in payload if isinstance(x, dict)
               and x.get("attributes", {}).get("bundleId") == bundle
               and isinstance(x.get("id"), str) and x["id"].isdigit()]
    if len(matches) != 1:
        raise ValueError("Expected exactly one matching Apple application")
    return matches[0]

def choose_number(floor, latest, counter):
    return max(positive_number(floor), positive_number(latest) + 1, positive_number(counter))

def replace_project_version(source, number):
    number = positive_number(number)
    result, count = re.subn(r"(?m)^(\s*CURRENT_PROJECT_VERSION\s*=\s*)[0-9]+;", lambda m: m[1]+str(number)+";", source)
    if count != 2:
        raise ValueError("Expected two Xcode build configurations")
    return result

def cli(*args):
    return subprocess.check_output(["app-store-connect", *args, "--no-color"], text=True).strip()

def latest_number(apple_id):
    return positive_number(cli("get-latest-build-number", apple_id, "--platform", "IOS", "--all-versions"))

def main():
    bundle = os.environ["BUNDLE_ID"]
    apple_id = app_id(json.loads(cli("apps", "list", "--bundle-id-identifier", bundle, "--strict-match-identifier", "--json")), bundle)
    if apple_id != "6803636196":
        raise ValueError("Unexpected SOLAPATH Apple record")
    latest = latest_number(apple_id)
    number = choose_number(os.environ["MIN_IOS_BUILD_NUMBER"], latest, os.environ["PROJECT_BUILD_NUMBER"])
    project = Path(os.environ["CM_BUILD_DIR"]) / os.environ["XCODE_PROJECT"] / "project.pbxproj"
    project.write_text(replace_project_version(project.read_text(), number))
    with open(os.environ["CM_ENV"], "a") as env:
        env.write(f"EXPECTED_BUILD_NUMBER={number}\nSOLAPATH_APPLE_ID={apple_id}\n")
    print(f"Apple highest visible iOS build: {latest}; allocated iOS build: {number}")

if __name__ == "__main__":
    main()
