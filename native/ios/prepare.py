#!/usr/bin/env python3
"""Prepares the Xcode project that `cargo tauri ios init` generated in gen/apple for the Harnessly iOS app (HRN-1903).

The generated project is not kept in git; this adds what the app needs on top of it, the same on every run:
  - the push entitlement (aps-environment), so the app can register with Apple's push service (plugins/push).

Run from native/ after `cargo tauri ios init --ci`.
"""
import pathlib
import plistlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
APPLE = ROOT / "gen" / "apple"


def main() -> int:
    found = sorted(APPLE.glob("*_iOS/*_iOS.entitlements"))
    if not found:
        print(f"prepare: no entitlements under {APPLE}; run `cargo tauri ios init --ci` first", file=sys.stderr)
        return 1
    for path in found:
        with path.open("rb") as f:
            ent = plistlib.load(f)
        # Xcode puts production into an App Store or TestFlight export by itself.
        ent["aps-environment"] = "development"
        with path.open("wb") as f:
            plistlib.dump(ent, f)
        print(f"prepare: push entitlement in {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
