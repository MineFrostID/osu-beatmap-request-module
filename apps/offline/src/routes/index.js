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
  loadSettings,
  openBrowser,
  saveDashboardSettings,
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

router.get("/", (req, res) => {
  const status = webCheck();
  if (status === 0) {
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
  });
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
    loggedIn: true,
  });
});

router.get("/settings/response-messages", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({
    templates: getResponseMessages(),
    defaults: DEFAULT_RESPONSE_MESSAGES,
    openInBrowser: getOpenInBrowser(),
  });
});

router.put("/settings/response-messages", (req, res) => {
  const { requestSent, beatmapNotFound, openInBrowser } = req.body || {};
  if (
    typeof requestSent !== "string" ||
    typeof beatmapNotFound !== "string" ||
    typeof openInBrowser !== "boolean"
  ) {
    return res.status(400).json({
      error: "Provide text templates and a boolean browser preference.",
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

  try {
    saveDashboardSettings(templates, openInBrowser);
    res.json({
      templates,
      defaults: DEFAULT_RESPONSE_MESSAGES,
      openInBrowser,
    });
  } catch (error) {
    cWarn("Failed to save response message settings:", error.message || error);
    res.status(500).json({
      error: "Could not save response message settings.",
    });
  }
});

router.get("/request/:id", async (req, res) => {
  if (!isLoggedIn()) {
    res.send("Please login first!");
    return;
  }
  const data = await sendRequest(req.params.id, "Anonymous");
  res.send(data);
});

router.get("/request/:id/:name", async (req, res) => {
  if (!isLoggedIn()) {
    res.send("Please login first!");
    return;
  }
  const data = await sendRequest(req.params.id, req.params.name);
  res.send(data);
});

module.exports = router;
