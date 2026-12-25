# Murmur

Free, open source dictation for macOS 14 and later. Tap Fn, speak, then finish with Fn to paste or Shift + Fn to paste and press Return. Setup requires an OpenAI API key. API charges may apply.

- [Build and run the Mac app](app/)
- [Website and support](https://murmur.aak.sh/)
- [Privacy policy](https://murmur.aak.sh/privacy/)

Murmur is covered by the repository’s [MIT license](../LICENSE).

## Website

Serve `site/public` as static files. Run `python3 site/check_store.py` to write the local availability flag. Until Apple lists the matching app ID and bundle ID in the US catalog, the site links to setup. The check exits successfully once the Mac App Store badge is enabled.

The demo plays a local synthetic voice clip generated with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx) and synthesized keyboard sounds. It uses no microphone or external API. The [Mac App Store badge](https://developer.apple.com/app-store/marketing/guidelines/) is Apple artwork and is excluded from the repository license.

Written by AI on behalf of Aakash N S.
