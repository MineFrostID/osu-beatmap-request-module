const express = require("express");
const { buildLoginUrl, redirectUser } = require("../services/osuAuthService");
const { isLoggedIn, loginBanchoJs } = require("../services/banchoService");
const { sendRequest } = require("../controllers/request");
const { readRequestHistory } = require("../services/requestHistoryService");
const { subscribeToRequestEvents } = require("../services/requestEventService");
const {
  webCheck,
  loadSettings,
  openBrowser,
} = require("../controllers/settings");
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
      displayDateTime: new Date(request.requestedAt).toLocaleString(
        undefined,
        {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        },
      ),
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
    return res.render("index", { history });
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
