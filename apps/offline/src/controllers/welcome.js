const path = require("path");
const fs = require("fs");
const os = require("os");
const { authorizeUser } = require("../services/osuAuthService.js");
const { connectBancho } = require("../services/banchoService.js");
const {
  loadSettings,
  isLogin,
  openBrowser,
  resetSettings,
} = require("../controllers/settings.js");
const config = require("../../config.json");
const {
  checkForUpdates,
  installUpdate,
} = require("../services/updateService.js");
const { cInfo, cWarn, cError } = require("../utils/consoleHelper.js");

const port = config.port || 3000;

const welcomeMessage = async () => {
  if (process.argv.includes("--skip-update-check-once")) {
    cWarn("Skipping the update check after a failed update attempt.");
    const updateErrorPath = path.join(
      os.tmpdir(),
      "osu-request-update-error.txt",
    );
    try {
      if (fs.existsSync(updateErrorPath)) {
        cWarn(fs.readFileSync(updateErrorPath, "utf8").trim());
        fs.unlinkSync(updateErrorPath);
      }
    } catch (error) {
      cWarn("Could not read the update error log:", error.message);
    }
  } else {
    const update = await checkForUpdates();
    if (update.updateAvailable && (await installUpdate(update))) {
      return true;
    }
  }

  cInfo("WELCOME TO OSU! REQUEST YOUTUBE BOT!");
  try {
    historyCheck();
    if (isLogin()) {
      const setting = loadSettings();

      const authorizeResult = await authorizeUser(setting.oauth_code.username);

      if (!authorizeResult) {
        resetSettings();
        cWarn("Authorization failed. Please login again.");
      } else {
        await connectBancho(
          setting.oauth_code.username,
          setting.legacy_api_key,
        );
        openBrowser(port);
        return false;
      }
    } else {
      resetSettings();
      cWarn("No valid login found");
    }
  } catch (error) {
    cError("Error loading settings:", error);
  }

  cInfo("Please login to your osu! account");
  cInfo(`Open this link to login: http://localhost:${port}`);
  openBrowser(port);
  return false;
};

const historyCheck = () => {
  const historyPath = path.join(process.cwd(), "history");
  if (!fs.existsSync(historyPath)) {
    fs.mkdirSync(historyPath);
  }
};

module.exports = { welcomeMessage, historyCheck };
