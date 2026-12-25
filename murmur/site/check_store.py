"""Publish the Mac App Store link only after Apple's public catalog lists Murmur."""
import json
from pathlib import Path
from urllib.request import urlopen

listing = Path(__file__).parent / "public" / "store.json"


def publish(app_id):
    temp = listing.with_suffix(".tmp")
    temp.write_text(json.dumps({"id": app_id}) + "\n")
    temp.replace(listing)


if __name__ == "__main__":
    if not listing.exists():
        publish(None)
    if json.loads(listing.read_text())["id"] == 6852057405:
        raise SystemExit(0)
    with urlopen("https://itunes.apple.com/lookup?id=6852057405&country=us", timeout=15) as response:
        matches = json.load(response)["results"]
    for app in matches:
        if app.get("trackId") == 6852057405 and app.get("bundleId") == "sh.aak.murmur":
            publish(6852057405)
            break
    else:
        raise SystemExit("Murmur is not yet listed.")
