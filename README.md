# Homebrew for Beamstream

An extension for [Beamstream](https://github.com/getbeamstream/beamstream), the keyboard launcher
for macOS: search, install and upgrade [Homebrew](https://brew.sh) formulae and casks without
opening a terminal.

## Install

In Beamstream, type `store`, select **Homebrew** and press ↩. Or by hand:

```sh
git clone https://github.com/getbeamstream/beamstream-brew \
  "$HOME/Library/Application Support/Beamstream/extensions/brew"
```

## Use

- `brew` lists what is outdated, with **Upgrade All** and **Update Homebrew**. ↩ on a package
  upgrades it, ⌘↩ opens its page on formulae.brew.sh.
- `brew ripgrep` searches formulae and casks: the exact name first, then the ones you have
  installed (✅). ↩ installs a package, ⌘↩ copies its `brew install` command.

Installs and upgrades run in the background, since they take longer than Beamstream waits for an
extension; a notification says when they are done, and their output is in `last.log` in the
extension's folder.

## How it works

`brew.js` is written in JavaScript for Automation, run by `osascript`, and calls `brew`. Searches
and the outdated list skip Homebrew's auto-update so they stay fast; the outdated and installed
lists are cached for 10 minutes in `.cache.json`, and dropped after each install or upgrade.
Package names are checked before they are passed to `brew`, and what you type reaches it as a single
argument, never as shell code.

```sh
osascript -l JavaScript brew.js "" | python3 -m json.tool
osascript -l JavaScript brew.js "ripgrep"
```

## Requirements

macOS 13 or later, Beamstream and Homebrew.

## License

MIT. This extension is not affiliated with the Homebrew project.
