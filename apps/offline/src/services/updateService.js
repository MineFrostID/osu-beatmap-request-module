const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const { Readable, Transform } = require("node:stream");
const packageJson = require("../../package.json");
const {
  cWarn,
  cUpdate,
} = require("../utils/consoleHelper.js");

const CURRENT_VERSION = packageJson.version;
const GITHUB_REPO = "MineFrostID/osu-beatmap-request-module";
const MAX_UPDATE_SIZE = 250 * 1024 * 1024;

function parseStableVersion(version) {
  if (typeof version !== "string") {
    throw new Error("Invalid version format; expected major.minor.patch");
  }

  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match) {
    throw new Error(
      `Invalid version "${version}"; expected stable major.minor.patch`,
    );
  }

  return match.slice(1).map(BigInt);
}

async function checkForUpdates() {
  try {
    const response = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
      {
        headers: {
          Accept: "application/vnd.github+json",
        },
        signal: AbortSignal.timeout(5000),
      },
    );

    if (!response.ok) {
      throw new Error(`GitHub API returned ${response.status}`);
    }

    const release = await response.json();
    if (
      !release ||
      typeof release !== "object" ||
      typeof release.tag_name !== "string"
    ) {
      throw new Error("Latest GitHub release has no valid tag_name");
    }

    const latestVersion = release.tag_name.replace(/^v/, "");

    if (compareVersions(latestVersion, CURRENT_VERSION) > 0) {
      const releaseAsset = getReleaseZipAsset(release.assets);

      cUpdate("A new version is available!");
      cUpdate(`Current version: ${CURRENT_VERSION}`);
      cUpdate(`Latest version:  ${latestVersion}`);
      cUpdate(`Release: ${release.html_url}\n`);

      return {
        updateAvailable: true,
        currentVersion: CURRENT_VERSION,
        latestVersion,
        releaseUrl: release.html_url,
        releaseAsset,
      };
    }

    cUpdate(`You're using the latest version (${CURRENT_VERSION}).`);

    return {
      updateAvailable: false,
      currentVersion: CURRENT_VERSION,
      latestVersion,
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);
    cWarn(`Could not check for updates: ${errorMessage}`);

    return {
      updateAvailable: false,
      currentVersion: CURRENT_VERSION,
      error: errorMessage,
    };
  }
}

function getReleaseZipAsset(assets) {
  const zipAssets = Array.isArray(assets)
    ? assets.filter(
        (asset) =>
          asset?.state === "uploaded" &&
          typeof asset.name === "string" &&
          asset.name.toLowerCase().endsWith(".zip"),
      )
    : [];

  if (zipAssets.length !== 1) {
    throw new Error(
      `Expected one uploaded ZIP asset in the release; found ${zipAssets.length}`,
    );
  }

  const [asset] = zipAssets;
  const assetUrl = new URL(asset.browser_download_url);
  const expectedPath = `/${GITHUB_REPO}/releases/download/`;
  const digestMatch = /^sha256:([a-f0-9]{64})$/i.exec(asset.digest || "");

  if (
    assetUrl.protocol !== "https:" ||
    assetUrl.hostname !== "github.com" ||
    assetUrl.username ||
    assetUrl.password ||
    assetUrl.search ||
    assetUrl.hash ||
    !assetUrl.pathname.startsWith(expectedPath)
  ) {
    throw new Error("Release ZIP has an invalid download URL");
  }

  if (
    path.basename(asset.name) !== asset.name ||
    asset.name.includes("/") ||
    asset.name.includes("\\")
  ) {
    throw new Error("Release ZIP has an invalid filename");
  }

  if (
    !Number.isSafeInteger(asset.size) ||
    asset.size <= 0 ||
    asset.size > MAX_UPDATE_SIZE
  ) {
    throw new Error("Release ZIP has an invalid or unsupported size");
  }

  if (!digestMatch) {
    throw new Error("Release ZIP does not have a valid SHA-256 digest");
  }

  return {
    name: asset.name,
    size: asset.size,
    digest: digestMatch[1].toLowerCase(),
    downloadUrl: asset.browser_download_url,
  };
}

async function installUpdate(update) {
  if (process.platform !== "win32" || !process.pkg) {
    cWarn(
      "Automatic installation is only available in the packaged Windows app.",
    );
    return false;
  }

  let updateDirectory;
  let updateErrorPath;
  let helperLaunchRequested = false;
  try {
    const asset = update.releaseAsset;
    if (!asset) throw new Error("Update release ZIP details are missing");

    const executablePath = process.execPath;
    const executableName = path.basename(executablePath);
    if (!executableName.toLowerCase().endsWith(".exe")) {
      throw new Error("Could not determine the current executable filename");
    }

    updateDirectory = await fsPromises.mkdtemp(
      path.join(path.dirname(executablePath), ".osu-request-update-"),
    );
    const zipPath = path.join(updateDirectory, asset.name);
    const helperPath = path.join(updateDirectory, "apply-update.ps1");
    const launcherPath = path.join(updateDirectory, "start-update.ps1");
    updateErrorPath = path.join(
      os.tmpdir(),
      "osu-request-update-error.txt",
    );

    cUpdate(`Downloading version ${update.latestVersion}...`);
    const response = await fetch(asset.downloadUrl, {
      headers: { Accept: "application/octet-stream" },
      signal: AbortSignal.timeout(120000),
    });

    if (!response.ok || !response.body) {
      throw new Error(`Release download returned HTTP ${response.status}`);
    }

    if (new URL(response.url).protocol !== "https:") {
      throw new Error("Release download redirected to a non-HTTPS URL");
    }

    let downloadedSize = 0;
    const sizeGuard = new Transform({
      transform(chunk, encoding, callback) {
        downloadedSize += chunk.length;
        if (downloadedSize > asset.size || downloadedSize > MAX_UPDATE_SIZE) {
          callback(new Error("Release download exceeded its declared size"));
          return;
        }
        callback(null, chunk);
      },
    });

    await pipeline(
      Readable.fromWeb(response.body),
      sizeGuard,
      fs.createWriteStream(zipPath, { flags: "wx" }),
    );

    if (downloadedSize !== asset.size) {
      throw new Error(
        `Release download size mismatch: expected ${asset.size}, received ${downloadedSize}`,
      );
    }

    const hash = crypto.createHash("sha256");
    for await (const chunk of fs.createReadStream(zipPath)) {
      hash.update(chunk);
    }
    if (hash.digest("hex") !== asset.digest) {
      throw new Error("Release ZIP SHA-256 verification failed");
    }

    const helperSource = fs.readFileSync(
      path.join(__dirname, "updateHelper.ps1"),
      "utf8",
    );
    await fsPromises.writeFile(helperPath, helperSource, {
      encoding: "utf8",
      flag: "wx",
    });

    const launcherSource = fs.readFileSync(
      path.join(__dirname, "updateLauncher.ps1"),
      "utf8",
    );
    await fsPromises.writeFile(launcherPath, launcherSource, {
      encoding: "utf8",
      flag: "wx",
    });

    const startupMarker =
      "PowerShell updater has not reported that its helper started.";
    await fsPromises.writeFile(
      updateErrorPath,
      startupMarker,
      { encoding: "utf8" },
    );

    const updater = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        launcherPath,
        helperPath,
        zipPath,
        executablePath,
        executableName,
        process.cwd(),
        String(process.pid),
        updateDirectory,
        updateErrorPath,
      ],
      { stdio: "ignore", windowsHide: true },
    );

    await new Promise((resolve, reject) => {
      updater.once("error", reject);
      updater.once("exit", (code, signal) => {
        if (code === 0) {
          resolve();
          return;
        }
        reject(
          new Error(
            `PowerShell launcher exited with ${code === null ? `signal ${signal}` : `code ${code}`}`,
          ),
        );
      });
    });
    helperLaunchRequested = true;

    const startupDeadline = Date.now() + 10000;
    let helperStarted = false;
    while (Date.now() < startupDeadline) {
      const status = await fsPromises.readFile(updateErrorPath, "utf8");
      if (status !== startupMarker) {
        helperStarted = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    if (!helperStarted) {
      throw new Error("PowerShell helper did not report startup within 10 seconds.");
    }

    cUpdate("Update verified and staged. Restarting to apply it.");
    return true;
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : String(error);
    cWarn(`Could not install update: ${errorMessage}`);

    if (updateErrorPath) {
      try {
        await fsPromises.writeFile(
          updateErrorPath,
          `Update launcher failed: ${errorMessage}`,
          { encoding: "utf8" },
        );
      } catch (logError) {
        cWarn(
          "Could not write updater diagnostics:",
          logError instanceof Error ? logError.message : logError,
        );
      }
    }

    if (updateDirectory && !helperLaunchRequested) {
      try {
        await fsPromises.rm(updateDirectory, { recursive: true, force: true });
      } catch (cleanupError) {
        cWarn(
          "Could not remove temporary update files:",
          cleanupError instanceof Error ? cleanupError.message : cleanupError,
        );
      }
    }

    return false;
  }
}

function compareVersions(a, b) {
  const versionA = parseStableVersion(a);
  const versionB = parseStableVersion(b);

  for (let index = 0; index < versionA.length; index++) {
    if (versionA[index] > versionB[index]) return 1;
    if (versionA[index] < versionB[index]) return -1;
  }

  return 0;
}

module.exports = { checkForUpdates, installUpdate };
