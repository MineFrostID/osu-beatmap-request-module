fetch("/loginInfo")
  .then((res) => res.json())
  .then((data) => {
    console.log("Login info:", data);
    const usernameSpan = document.getElementById("usernameLogin");

    if (data.username) {
      usernameSpan.textContent = data.username;
    } else {
      usernameSpan.textContent = "Guest";
    }
  })
  .catch((err) => {
    console.error("Failed to load login info:", err);
    document.getElementById("usernameLogin").textContent = "Unknown";
  });

const settingsDialog = document.getElementById("settings-dialog");
const openSettingsButton = document.getElementById("open-settings");
const closeSettingsButton = document.getElementById("close-settings");
const cancelSettingsButton = document.getElementById("cancel-settings");
const settingsForm = document.getElementById("settings-form");
const requestSentTemplate = document.getElementById("request-sent-template");
const beatmapNotFoundTemplate = document.getElementById(
  "beatmap-not-found-template",
);
const openInBrowserCheckbox = document.getElementById("open-in-browser");
const noDmModeCheckbox = document.getElementById("no-dm-mode");
const settingsStatus = document.getElementById("settings-status");
let responseMessageSettingsLoaded = false;
let openInBrowser = document.body.dataset.openInBrowser === "true";
let noDmMode = document.body.dataset.noDmMode === "true";
const banchoConnected = document.body.dataset.banchoConnected === "true";
let savedResponseMessageSettings = null;

const updateHistoryCardLinks = () => {
  document.querySelectorAll(".history-card[data-beatmap-id]").forEach((card) => {
    const beatmapId = card.dataset.beatmapId;
    card.href = openInBrowser
      ? `https://osu.ppy.sh/b/${beatmapId}`
      : `osu://b/${beatmapId}`;

    if (openInBrowser) {
      card.target = "_blank";
      card.rel = "noopener noreferrer";
    } else {
      card.removeAttribute("target");
      card.removeAttribute("rel");
    }
  });
};

const setSettingsStatus = (message, state = "") => {
  settingsStatus.textContent = message;
  settingsStatus.dataset.state = state;
};

const readSettingsResponse = async (response) => {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      data?.error || `Settings request failed (${response.status}).`,
    );
  }
  if (
    !data?.templates ||
    !data?.defaults ||
    typeof data.noDmMode !== "boolean"
  ) {
    throw new Error("The server returned invalid response message settings.");
  }
  return data;
};

const applyResponseMessageSettings = (data) => {
  requestSentTemplate.value = data.templates.requestSent || "";
  beatmapNotFoundTemplate.value = data.templates.beatmapNotFound || "";
  openInBrowserCheckbox.checked = data.openInBrowser === true;
  requestSentTemplate.placeholder = data.defaults.requestSent;
  beatmapNotFoundTemplate.placeholder = data.defaults.beatmapNotFound;
  openInBrowser = data.openInBrowser === true;
  noDmMode = !banchoConnected || data.noDmMode;
  noDmModeCheckbox.checked = noDmMode;
  noDmModeCheckbox.disabled = !banchoConnected;
  const modeDescription = document.getElementById("dashboard-mode-description");
  const modeStatus = document.getElementById("dashboard-mode-status");
  if (modeDescription && modeStatus) {
    if (noDmMode) {
      modeDescription.textContent =
        "No-DM Mode is enabled. Requests return beatmap data and appear in history, but no messages are sent to osu! chat.";
      modeStatus.textContent = "✔ No-DM Mode active";
    } else {
      modeDescription.textContent = banchoConnected
        ? "You are successfully logged in and the request module is ready."
        : "osu! OAuth is connected. Connect Bancho.js to send chat messages.";
      modeStatus.textContent = banchoConnected
        ? "✔ Connected to Bancho.js"
        : "✔ Bancho.js is not connected";
    }
  }
  savedResponseMessageSettings = {
    templates: { ...data.templates },
    defaults: { ...data.defaults },
    openInBrowser,
    noDmMode,
  };
  updateHistoryCardLinks();
};

const loadResponseMessageSettings = async () => {
  setSettingsStatus("Loading settings...");
  try {
    const response = await fetch("/settings/response-messages", {
      cache: "no-store",
    });
    const data = await readSettingsResponse(response);
    applyResponseMessageSettings(data);
    responseMessageSettingsLoaded = true;
    setSettingsStatus("");
  } catch (error) {
    console.error("Failed to load response message settings:", error);
    setSettingsStatus(error.message, "error");
  }
};

if (
  settingsDialog &&
  openSettingsButton &&
  closeSettingsButton &&
  cancelSettingsButton &&
  settingsForm &&
  requestSentTemplate &&
  beatmapNotFoundTemplate &&
  openInBrowserCheckbox &&
  noDmModeCheckbox &&
  settingsStatus
) {
  openSettingsButton.addEventListener("click", () => {
    setSettingsStatus("");
    settingsDialog.showModal();
    if (!responseMessageSettingsLoaded) {
      loadResponseMessageSettings();
    }
  });

  settingsDialog.addEventListener("close", () => {
    if (responseMessageSettingsLoaded && savedResponseMessageSettings) {
      applyResponseMessageSettings(savedResponseMessageSettings);
    }
    setSettingsStatus("");
  });

  closeSettingsButton.addEventListener("click", () => settingsDialog.close());
  cancelSettingsButton.addEventListener("click", () => settingsDialog.close());
  settingsDialog.addEventListener("click", (event) => {
    if (event.target === settingsDialog) {
      settingsDialog.close();
    }
  });

  settingsForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const saveButton = settingsForm.querySelector('button[type="submit"]');
    saveButton.disabled = true;
    setSettingsStatus("Saving settings...");

    try {
      const response = await fetch("/settings/response-messages", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestSent: requestSentTemplate.value,
          beatmapNotFound: beatmapNotFoundTemplate.value,
          openInBrowser: openInBrowserCheckbox.checked,
          noDmMode: noDmModeCheckbox.checked,
        }),
      });
      const data = await readSettingsResponse(response);
      applyResponseMessageSettings(data);
      responseMessageSettingsLoaded = true;
      setSettingsStatus("Settings saved.");
    } catch (error) {
      console.error("Failed to save response message settings:", error);
      setSettingsStatus(error.message, "error");
    } finally {
      saveButton.disabled = false;
    }
  });
}

const historyGrid = document.getElementById("history-grid");
const historyCount = document.getElementById("history-count");
const historyEmpty = document.getElementById("history-empty");
const historyFilter = document.getElementById("history-filter");
const historyPagination = document.getElementById("history-pagination");
const historyPageIndicator = document.getElementById("history-page-indicator");
const previousPageButton = document.getElementById("history-previous");
const nextPageButton = document.getElementById("history-next");
const HISTORY_PAGE_SIZE = 9;

let historyCards = historyGrid ? Array.from(historyGrid.children) : [];
let currentPage = 1;

const createTextElement = (tag, className, text) => {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
};

const createStatIcon = (name) => {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.classList.add("history-stat-icon");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");

  const use = document.createElementNS(namespace, "use");
  use.setAttribute("href", `#icon-${name}`);
  icon.append(use);

  return icon;
};

const formatDateTime = (value, serverFormattedValue) => {
  if (serverFormattedValue) return serverFormattedValue;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";

  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
};

const formatLength = (seconds) => {
  if (!Number.isFinite(seconds)) return "—";
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${remainingSeconds}`;
};

const formatMetric = (value) =>
  Number.isFinite(value) ? String(value) : "—";

const createHistoryCard = (request) => {
  const card = document.createElement("a");
  card.className = "history-card";
  card.dataset.beatmapId = request.beatmapId;
  card.href = openInBrowser
    ? request.url
    : `osu://b/${request.beatmapId}`;
  if (openInBrowser) {
    card.target = "_blank";
    card.rel = "noopener noreferrer";
  }
  card.setAttribute(
    "aria-label",
    `Open ${request.title} by ${request.artist} on osu!`,
  );

  const imageContainer = createTextElement("div", "history-card-image", "");
  if (request.coverImage) {
    const image = document.createElement("img");
    image.className = "history-cover";
    image.src = request.coverImage;
    image.alt = "";
    image.loading = "lazy";
    imageContainer.append(image);
  }
  card.append(imageContainer);

  const content = createTextElement("div", "history-card-content", "");
  const top = createTextElement("div", "history-card-top", "");
  const time = createTextElement(
    "time",
    "",
    formatDateTime(request.requestedAt, request.displayDateTime),
  );
  time.dateTime = request.requestedAt;
  top.append(time, createTextElement("span", "history-mods", request.mods));
  content.append(top);

  const details = createTextElement("div", "history-card-details", "");
  details.append(
    createTextElement("h3", "history-title", request.title),
    createTextElement("p", "history-artist", request.artist),
  );

  const credits = createTextElement("div", "history-credits", "");
  for (const [label, value] of [
    ["Mapper", request.mapper],
    ["Requested by", request.requester],
  ]) {
    const row = createTextElement("p", "history-meta", "");
    row.append(
      createTextElement("span", "history-meta-label", `${label}:`),
      document.createTextNode(` ${value}`),
    );
    credits.append(row);
  }
  details.append(credits);
  content.append(details);

  const rating = Number.isFinite(request.difficultyRating)
    ? request.difficultyRating.toFixed(2)
    : "—";
  const stats = createTextElement("div", "history-stats", "");
  stats.setAttribute("aria-label", "Beatmap statistics");
  for (const [label, iconName, tooltip, value] of [
    ["Star rating", "star-rating", "Star rating (SR)", rating],
    ["Length", "length", "Length", formatLength(request.totalLength)],
    [
      "BPM",
      "bpm",
      "Beats per minute (BPM)",
      formatMetric(request.bpm),
    ],
    ["CS", "cs", "Circle size (CS)", formatMetric(request.cs)],
    ["HP", "hp", "Health drain (HP)", formatMetric(request.hp)],
    ["OD", "od", "Overall difficulty (OD)", formatMetric(request.od)],
    ["AR", "ar", "Approach rate (AR)", formatMetric(request.ar)],
  ]) {
    const stat = createTextElement("div", "history-stat", "");
    stat.setAttribute("role", "img");
    stat.setAttribute("aria-label", `${label}: ${value}`);
    stat.dataset.tooltip = tooltip;
    stat.append(
      createStatIcon(iconName),
      createTextElement("strong", "history-stat-value", value),
    );
    stats.append(stat);
  }
  content.append(stats);
  card.append(content);

  return card;
};

const getFilteredHistoryCards = () => {
  if (historyFilter.value !== "last-24-hours") return historyCards;

  const now = Date.now();
  const cutoff = now - 24 * 60 * 60 * 1000;

  return historyCards.filter((card) => {
    const requestedAt = Date.parse(card.querySelector("time")?.dateTime || "");
    return Number.isFinite(requestedAt) && requestedAt >= cutoff && requestedAt <= now;
  });
};

const renderHistory = () => {
  const filteredCards = getFilteredHistoryCards();
  const pageCount = Math.max(1, Math.ceil(filteredCards.length / HISTORY_PAGE_SIZE));
  currentPage = Math.min(currentPage, pageCount);

  const firstCardIndex = (currentPage - 1) * HISTORY_PAGE_SIZE;
  const visibleCards = new Set(
    filteredCards.slice(firstCardIndex, firstCardIndex + HISTORY_PAGE_SIZE),
  );

  for (const card of historyCards) {
    card.hidden = !visibleCards.has(card);
  }

  historyCount.textContent = `${filteredCards.length} ${
    filteredCards.length === 1 ? "request" : "requests"
  }`;
  historyPagination.hidden = filteredCards.length <= HISTORY_PAGE_SIZE;
  historyPageIndicator.textContent = `Page ${currentPage} of ${pageCount}`;
  previousPageButton.disabled = currentPage === 1;
  nextPageButton.disabled = currentPage === pageCount;

  if (filteredCards.length === 0) {
    historyEmpty.textContent =
      historyCards.length > 0 && historyFilter.value === "last-24-hours"
        ? "No requests in the last 24 hours."
        : "No requests yet. Your requested beatmaps will appear here.";
    historyEmpty.classList.remove("hidden");
  } else {
    historyEmpty.classList.add("hidden");
  }
};

if (
  historyGrid &&
  historyCount &&
  historyEmpty &&
  historyFilter &&
  historyPagination &&
  historyPageIndicator &&
  previousPageButton &&
  nextPageButton
) {
  historyFilter.addEventListener("change", () => {
    currentPage = 1;
    renderHistory();
  });

  previousPageButton.addEventListener("click", () => {
    if (currentPage > 1) {
      currentPage -= 1;
      renderHistory();
    }
  });

  nextPageButton.addEventListener("click", () => {
    currentPage += 1;
    renderHistory();
  });

  renderHistory();

  const eventSource = new EventSource("/events");

  eventSource.onmessage = (event) => {
    let request;
    try {
      request = JSON.parse(event.data);
    } catch (error) {
      console.error("Failed to parse live request history:", error);
      return;
    }

    if (!request || typeof request !== "object") {
      console.error("Received invalid live request history data.");
      return;
    }

    const card = createHistoryCard(request);
    historyCards.unshift(card);
    historyGrid.prepend(card);
    currentPage = 1;
    renderHistory();
  };

  eventSource.onerror = (error) => {
    console.error("Live request history connection interrupted; reconnecting.", error);
  };
}
