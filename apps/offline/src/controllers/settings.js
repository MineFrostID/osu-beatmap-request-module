const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");
const { cError, cWarn } = require("../utils/consoleHelper.js");

const settingsPath = path.join(path.dirname(process.execPath), "setting.json");
let dashboardAccessMode = false;

function ensureSettingsFile() {
  if (!fs.existsSync(settingsPath)) {
    fs.writeFileSync(settingsPath, "{}", "utf8");
  }
}

function loadSettings() {
  ensureSettingsFile();

  try {
    const raw = fs.readFileSync(settingsPath, "utf8");
    return JSON.parse(raw || "{}");
  } catch (error) {
    cWarn("Setting file corrupted. Resetting...");
    resetSettings();
    return {};
  }
}

function saveSettings(data) {
  fs.writeFileSync(settingsPath, JSON.stringify(data, null, 2), "utf8");
}

function getResponseMessages() {
  const settings = loadSettings();
  const responseMessages =
    settings && typeof settings === "object"
      ? settings.responseMessages
      : null;
  return {
    requestSent:
      typeof responseMessages?.requestSent === "string"
        ? responseMessages.requestSent
        : "",
    beatmapNotFound:
      typeof responseMessages?.beatmapNotFound === "string"
        ? responseMessages.beatmapNotFound
        : "",
  };
}

function getOpenInBrowser() {
  const settings = loadSettings();
  return settings?.openInBrowser === true;
}

function getNoDmMode() {
  const settings = loadSettings();
  return settings?.noDmMode === true;
}

function saveDashboardSettings(responseMessages, openInBrowser, noDmMode) {
  const settings = loadSettings();
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Settings file must contain a JSON object.");
  }

  settings.responseMessages = responseMessages;
  settings.openInBrowser = openInBrowser;
  settings.noDmMode = noDmMode;
  saveSettings(settings);
  return { responseMessages, openInBrowser, noDmMode };
}

function saveNoDmMode(noDmMode) {
  const settings = loadSettings();
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Settings file must contain a JSON object.");
  }

  settings.noDmMode = noDmMode;
  saveSettings(settings);
}

function resetSettings() {
  saveSettings({});
}

function isLogin() {
  const setting = loadSettings();

  const hasOauth = !!setting.oauth_code;
  const hasLegacy = !!setting.legacy_api_key;

  if (hasOauth && hasLegacy) {
    return true;
  }

  if (hasOauth || hasLegacy) {
    cWarn("Partial login detected. Resetting settings...");
    resetSettings();
  }

  return false;
}

function webCheck() {
  if (dashboardAccessMode) return 0;

  const setting = loadSettings();

  if (setting.oauth_code && setting.legacy_api_key) return 0;
  if (setting.oauth_code) return 1;
  return 2;
}

function enableDashboardAccessMode() {
  dashboardAccessMode = true;
}

const openBrowser = async (port) => {
  try {
    const url = `http://localhost:${port}`;
    if (process.platform === "win32") {
      exec(`start ${url}`);
    } else if (process.platform === "darwin") {
      exec(`open ${url}`);
    } else {
      exec(`xdg-open ${url}`);
    }
  } catch (error) {
    cError("Error opening browser:", error);
  }
};

module.exports = {
  loadSettings,
  saveSettings,
  getResponseMessages,
  getOpenInBrowser,
  getNoDmMode,
  saveDashboardSettings,
  saveNoDmMode,
  resetSettings,
  isLogin,
  webCheck,
  enableDashboardAccessMode,
  openBrowser,
};
