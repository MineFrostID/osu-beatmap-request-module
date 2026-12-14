const express = require("express");
const { buildLoginUrl, redirectUser } = require("../services/osuAuthService");
const { isLoggedIn, loginBanchoJs } = require("../services/banchoService");
const { sendRequest } = require("../controllers/request");
const {
  formatRequestDateTime,
  readRequestHistory,
} = require("../services/requestHistoryService");
const { subscribeToRequestEvents } = require("../services/requestEventService");
const {
  webCheck,
  getResponseMessages,
  getOpenInBrowser,
  getNoDmMode,
  loadSettings,
  openBrowser,
  saveDashboardSettings,
  saveNoDmMode,
  enableDashboardAccessMode,
} = require("../controllers/settings");
const {
  DEFAULT_RESPONSE_MESSAGES,
  MAX_RESPONSE_MESSAGE_LENGTH,
} = require("../utils/responseMessageTemplate");
const { cWarn } = require("../utils/consoleHelper");
const port = require("../../config.json").port || 3000;

const router = express.Router();

const formatBeatmapLength = (seconds) => {
  if (!Number.isFinite(seconds)) return "—";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
};

const formatMetric = (value) =>
  Number.isFinite(value) ? String(value) : "—";

const getEffectiveNoDmMode = () => getNoDmMode() || !isLoggedIn();

router.get("/", (req, res) => {
  const status = webCheck();
  if (status === 0) {
    const banchoConnected = isLoggedIn();
    const noDmMode = getNoDmMode() || !banchoConnected;
    const history = readRequestHistory().map((request) => ({
      ...request,
      displayDateTime: formatRequestDateTime(request.requestedAt),
      displayDifficultyRating: Number.isFinite(request.difficultyRating)
        ? request.difficultyRating.toFixed(2)
        : "—",
      displayLength: formatBeatmapLength(request.totalLength),
      displayBpm: formatMetric(request.bpm),
      displayCs: formatMetric(request.cs),
      displayHp: formatMetric(request.hp),
      displayOd: formatMetric(request.od),
      displayAr: formatMetric(request.ar),
    }));
    return res.render("index", {
      history,
      openInBrowser: getOpenInBrowser(),
      noDmMode,
      banchoConnected,
    });
  }
  if (status === 1) return res.render("api");
  return res.render("oauth");
});

router.get("/events", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  const unsubscribe = subscribeToRequestEvents(res);
  const keepAlive = setInterval(() => {
    res.write(": keep-alive\n\n");
  }, 25000);

  res.on("close", () => {
    clearInterval(keepAlive);
    unsubscribe();
  });

  res.write("retry: 3000\n\n");
});

router.get("/status", (req, res) => {
  return res.json({
    status: "online",
    loggedIn: isLoggedIn(),
    noDmMode: getEffectiveNoDmMode(),
  });
});

router.post("/no-dm-mode", (req, res) => {
  if (webCheck() !== 1) {
    return res.redirect("/");
  }

  try {
    saveNoDmMode(true);
    enableDashboardAccessMode();
    res.redirect("/");
  } catch (error) {
    cWarn("Failed to enable No-DM Mode:", error.message || error);
    res.status(500).send("Could not enable No-DM Mode.");
  }
});

router.get("/bancho-login", (req, res) => {
  if (!loadSettings().oauth_code) {
    return res.redirect("/");
  }

  res.render("api");
});

router.get("/login", async (req, res) => {
  if (isLoggedIn()) {
    openBrowser(port);
    return;
  }
  res.redirect(buildLoginUrl());
});

router.get("/callback", async (req, res) => {
  if (isLoggedIn()) {
    res.send("Already logged in!");
    return;
  }
  const code = req.query.code;
  await redirectUser(code);
  res.redirect("/");
});

router.post("/banchoJS", async (req, res) => {
  const api = req.body.api;
  const username = loadSettings().oauth_code?.username || "";
  await loginBanchoJs(username, api);
  res.redirect("/");
});

router.get("/loginInfo", (req, res) => {
  const setting = loadSettings();
  res.json({
    username: setting.oauth_code?.username || null,
    hasLegacy: !!setting.legacy_api_key,
    loggedIn: isLoggedIn(),
    noDmMode: getEffectiveNoDmMode(),
    banchoConnected: isLoggedIn(),
  });
});

router.get("/settings/response-messages", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    templates: getResponseMessages(),
    defaults: DEFAULT_RESPONSE_MESSAGES,
    openInBrowser: getOpenInBrowser(),
    noDmMode: getEffectiveNoDmMode(),
  });
});

router.put("/settings/response-messages", (req, res) => {
  const {
    requestSent,
    beatmapNotFound,
    openInBrowser,
    noDmMode,
  } = req.body || {};
  if (
    typeof requestSent !== "string" ||
    typeof beatmapNotFound !== "string" ||
    typeof openInBrowser !== "boolean" ||
    typeof noDmMode !== "boolean"
  ) {
    return res.status(400).json({
      error: "Provide text templates and boolean dashboard preferences.",
    });
  }

  if (
    requestSent.length > MAX_RESPONSE_MESSAGE_LENGTH ||
    beatmapNotFound.length > MAX_RESPONSE_MESSAGE_LENGTH
  ) {
    return res.status(400).json({
      error: `Each response message must be ${MAX_RESPONSE_MESSAGE_LENGTH} characters or fewer.`,
    });
  }

  const templates = {
    requestSent: requestSent.trim() ? requestSent : "",
    beatmapNotFound: beatmapNotFound.trim() ? beatmapNotFound : "",
  };
  const effectiveNoDmMode = noDmMode || !isLoggedIn();

  try {
    saveDashboardSettings(templates, openInBrowser, effectiveNoDmMode);
    res.json({
      templates,
      defaults: DEFAULT_RESPONSE_MESSAGES,
      openInBrowser,
      noDmMode: effectiveNoDmMode,
    });
  } catch (error) {
    cWarn("Failed to save response message settings:", error.message || error);
    res.status(500).json({
      error: "Could not save response message settings.",
    });
  }
});

router.get("/request/:id", async (req, res) => {
  const settings = loadSettings();
  if (!settings.oauth_code) {
    res.send("Please login first!");
    return;
  }
  const noDmMode = getEffectiveNoDmMode();
  const data = await sendRequest(req.params.id, "Anonymous", {
    sendToChat: !noDmMode,
  });
  res.send(data);
});

router.get("/request/:id/:name", async (req, res) => {
  const settings = loadSettings();
  if (!settings.oauth_code) {
    res.send("Please login first!");
    return;
  }
  const noDmMode = getEffectiveNoDmMode();
  const data = await sendRequest(req.params.id, req.params.name, {
    sendToChat: !noDmMode,
  });
  res.send(data);
});

module.exports = router;
