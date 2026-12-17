// Homebrew from Beamstream, written in JavaScript for Automation so it needs nothing else and
// prints its results with JSON.stringify.
//
// With nothing typed: what is outdated, Upgrade All and Update Homebrew. With text: formulae and
// casks matching it, the installed ones marked. Installs and upgrades take longer than Beamstream
// waits for a command, so they run in the background and end with a notification.
//
// Called with the query to list rows, or with "--do <command> [name]" by a row's run action.

ObjC.import("Foundation");

/** Outdated packages and the installed list are read again after this long. */
const CACHE_SECONDS = 10 * 60;
/** Reading is fast only without Homebrew's auto-update; installs and upgrades keep it. */
const READ_ONLY = "HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_ENV_HINTS=1";
const NAME = /^[\w@+.\/-]+$/;
const app = Application.currentApplication();
app.includeStandardAdditions = true;

function run(argv) {
    if (!has("brew")) {
        return results([{
            title: "Install Homebrew",
            subtitle: "The package manager for macOS",
            icon: "🍺",
            action: { type: "open", target: "https://brew.sh", label: "Open brew.sh" },
        }]);
    }
    if (argv[0] === "--do") {
        return perform(argv[1], argv[2]);
    }
    const query = (argv[0] || "").trim();
    return results(query ? search(query) : overview());
}

/** Upgrade All, Update Homebrew, then each outdated package. */
function overview() {
    const state = cached();
    const rows = [];
    if (state.outdated.length > 0) {
        rows.push({
            title: "Upgrade All",
            subtitle: `${state.outdated.length} outdated`,
            icon: "⬆️",
            action: { type: "run", args: ["--do", "upgrade-all"], label: "Upgrade All" },
        });
    } else {
        rows.push({ title: "Everything Is Up to Date", subtitle: "As of the last check", icon: "✅" });
    }
    rows.push({
        title: "Update Homebrew",
        subtitle: "Fetch the newest list of formulae and casks",
        icon: "🔄",
        action: { type: "run", args: ["--do", "update"], label: "Update" },
    });
    for (const p of state.outdated) {
        rows.push({
            title: p.name,
            subtitle: `${p.installed} → ${p.current}`,
            accessory: p.cask ? "Cask" : "Formula",
            icon: "📦",
            action: { type: "run", args: ["--do", "upgrade", p.name], label: "Upgrade" },
            alt: { type: "open", target: page(p.name, p.cask), label: "Open on brew.sh" },
        });
    }
    return rows;
}

/** Formulae and casks whose name matches, installed ones first. */
function search(query) {
    const state = cached();
    const out = shell(`${READ_ONLY} brew search --formula ${quote(query)} 2>/dev/null; echo ---;
        ${READ_ONLY} brew search --cask ${quote(query)} 2>/dev/null; true`);
    const [formulae, casks] = out.split("---").map((part) => part.split("\n").map((l) => l.trim()).filter((l) => NAME.test(l)));
    const rows = [].concat(
        formulae.map((name) => found(name, false, state.formulae.includes(name))),
        casks.map((name) => found(name, true, state.casks.includes(name))),
    );
    // The exact name first, then installed packages.
    const rank = (row) => (row.title === query ? 2 : 0) + (row.accessory.startsWith("Installed") ? 1 : 0);
    rows.sort((a, b) => rank(b) - rank(a));
    if (rows.length === 0) {
        return [{
            title: `No Formula or Cask Named “${query}”`,
            icon: "🔍",
            action: { type: "open", target: `https://formulae.brew.sh/search?q=${encodeURIComponent(query)}`, label: "Search brew.sh" },
        }];
    }
    return rows.slice(0, 30);
}

function found(name, cask, installed) {
    const kind = cask ? "Cask" : "Formula";
    return {
        title: name,
        subtitle: kind,
        accessory: installed ? `Installed ${kind}` : kind,
        icon: installed ? "✅" : "📦",
        action: installed
            ? { type: "open", target: page(name, cask), label: "Open on brew.sh" }
            : { type: "run", args: ["--do", cask ? "install-cask" : "install", name], label: "Install" },
        alt: { type: "copy", text: `brew install ${cask ? "--cask " : ""}${name}`, label: "Copy Install Command" },
    };
}

function page(name, cask) {
    return `https://formulae.brew.sh/${cask ? "cask" : "formula"}/${name}`;
}

/** Starts a command in the background and returns the message shown in the footer. */
function perform(command, name) {
    if (name !== undefined && !NAME.test(name)) {
        return `Not a package name: ${name}`;
    }
    const jobs = {
        "install": [`brew install ${name}`, `Installing ${name}`, `${name} installed`],
        "install-cask": [`brew install --cask ${name}`, `Installing ${name}`, `${name} installed`],
        "upgrade": [`brew upgrade ${name}`, `Upgrading ${name}`, `${name} upgraded`],
        "upgrade-all": ["brew upgrade", "Upgrading everything", "Everything upgraded"],
        "update": ["brew update", "Updating Homebrew", "Homebrew updated"],
    };
    const job = jobs[command];
    if (!job) {
        return `Unknown command: ${command}`;
    }
    const [line, starting, done] = job;
    const log = `${folder()}/last.log`;
    const notify = (text) => `osascript -e ${quote(`display notification "${text}" with title "Homebrew"`)}`;
    // The cache is dropped at the end so the next look shows the new state. Every output goes to the
    // log, so Beamstream doesn't wait on the job.
    shell(`( ${line} > ${quote(log)} 2>&1 && ${notify(done)} || ${notify(`Failed: ${line}. See ${log}`)};
        rm -f ${quote(cachePath())} ) > /dev/null 2>&1 &`);
    return `${starting} in the background…`;
}

// ---------- outdated and installed packages, cached in the extension's folder ----------

function cached() {
    const saved = readCache();
    if (saved) {
        return saved;
    }
    const out = shell(`${READ_ONLY} brew outdated --json=v2 2>/dev/null; echo; echo ---;
        brew list -1 --formula 2>/dev/null; echo ---; brew list -1 --cask 2>/dev/null; true`);
    const [outdatedJson, formulae, casks] = out.split("---");
    const outdated = JSON.parse(outdatedJson.trim() || '{"formulae": [], "casks": []}');
    const version = (p) => ({
        name: p.name,
        installed: (p.installed_versions || []).join(", "),
        current: p.current_version,
    });
    const state = {
        outdated: outdated.formulae.map((p) => ({ ...version(p), cask: false }))
            .concat(outdated.casks.map((p) => ({ ...version(p), cask: true }))),
        formulae: formulae.split("\n").map((l) => l.trim()).filter(Boolean),
        casks: casks.split("\n").map((l) => l.trim()).filter(Boolean),
    };
    writeCache(state);
    return state;
}

function folder() {
    return env("BEAMSTREAM_EXTENSION_DIR") || ".";
}

function cachePath() {
    return `${folder()}/.cache.json`;
}

function readCache() {
    const text = $.NSString.stringWithContentsOfFileEncodingError(cachePath(), $.NSUTF8StringEncoding, null);
    if (text.isNil()) {
        return null;
    }
    try {
        const cache = JSON.parse(text.js);
        return Date.now() / 1000 - cache.at < CACHE_SECONDS ? cache.state : null;
    } catch (e) {
        return null;
    }
}

function writeCache(state) {
    const text = $(JSON.stringify({ at: Date.now() / 1000, state }));
    text.writeToFileAtomicallyEncodingError(cachePath(), true, $.NSUTF8StringEncoding, null);
}

// ---------- the shell ----------

function env(name) {
    const value = $.NSProcessInfo.processInfo.environment.objectForKey(name);
    return value.isNil() ? "" : value.js;
}

/** Runs a command with the PATH Beamstream gave us; `do shell script` would use a bare one. */
function shell(command) {
    return app.doShellScript(`export PATH=${quote(env("PATH") || "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")}; ${command}`, {
        alteringLineEndings: false,
    });
}

function has(tool) {
    try {
        shell(`command -v ${tool}`);
        return true;
    } catch (e) {
        return false;
    }
}

/** Single-quoted for the shell, so any text stays one argument. */
function quote(text) {
    return `'${String(text).replace(/'/g, "'\\''")}'`;
}

function results(rows) {
    return JSON.stringify({ items: rows });
}
