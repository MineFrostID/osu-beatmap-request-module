const { v2 } = require("osu-api-extended");
const banchojs = require("bancho.js");
const {
  getClient,
  getUsers,
  isLoggedIn,
} = require("../services/banchoService");
const { getResponseMessages } = require("./settings");
const {
  historyRequest,
  successTemplate,
  notFoundTemplate,
} = require("../utils/templateHelper");
const {
  formatRequestDateTime,
  saveRequestHistory,
} = require("../services/requestHistoryService");
const { publishRequestEvent } = require("../services/requestEventService");
const { cWarn, cLog } = require("../utils/consoleHelper.js");
const {
  DEFAULT_RESPONSE_MESSAGES,
  renderResponseMessage,
} = require("../utils/responseMessageTemplate");

const MODS = new Set([
  "EZ",
  "NF",
  "HT",
  "HR",
  "SD",
  "PF",
  "DT",
  "NC",
  "HD",
  "FL",
  "RX",
  "AP",
  "SO",
  "V2",
]);

const sendRequest = async (input, username, { sendToChat = true } = {}) => {
  try {
    if (sendToChat && !isLoggedIn()) {
      cWarn("BanchoJS not connected. Please login first.");
      const response = {
        status: "error",
        message: "BanchoJS not connected. Please login first.",
      };
      return response;
    }

    // Beatmap ID check
    const reqArr = input.trim().split(/\s+/);
    const idToken = reqArr[0];

    if (!/^\d+$/.test(idToken)) {
      return {
        status: "error",
        message: "Invalid beatmap id.",
      };
    }

    const beatmapId = Number(idToken);

    if (!Number.isSafeInteger(beatmapId) || beatmapId <= 0) {
      return {
        status: "error",
        message: "Invalid beatmap id.",
      };
    }

    // Mods check
    const foundMods = new Set();
    const regex = /\b(?:EZ|NF|HT|HR|SD|PF|DT|NC|HD|FL|RX|AP|SO|V2)+\b/g;
    const matches = input.toUpperCase().match(regex) || [];
    for (const match of matches) {
      let remaining = match;
      while (remaining.length > 0) {
        const mod = [...MODS]
          .sort((a, b) => b.length - a.length)
          .find((m) => remaining.startsWith(m));
        if (!mod) break;
        foundMods.add(mod);
        remaining = remaining.slice(mod.length);
      }
    }

    const CONFLICTING_MODS = [
      new Set(["DT", "NC", "HT"]),
      new Set(["HR", "EZ"]),
      new Set(["SD", "PF"]),
      new Set(["RX", "AP", "SO"]),
    ];
    for (const group of CONFLICTING_MODS) {
      const matchedMods = [...foundMods].filter((mod) => group.has(mod));
      for (const mod of matchedMods.slice(1)) {
        foundMods.delete(mod);
      }
    }

    let reqMods = foundMods.size > 0 ? [...foundMods].join("") : "NM";

    let data;
    try {
      data = await v2.beatmap.id.details(beatmapId);
    } catch (e) {
      cWarn("Error fetching beatmap:", e);
      const response = {
        status: "error",
        message: "Error fetching beatmap.",
      };
      return response;
    }

    if (!data || data.error) {
      notFoundTemplate(DEFAULT_RESPONSE_MESSAGES.beatmapNotFound);
      const response = {
        status: "notfound",
        message: renderResponseMessage(
          getResponseMessages().beatmapNotFound,
          DEFAULT_RESPONSE_MESSAGES.beatmapNotFound,
          {
            username,
            requester: username,
            beatmap_id: beatmapId,
            mods: reqMods,
          },
        ),
      };
      return response;
    }

    try {
      const mapUrl = `https://osu.ppy.sh/b/${data.id}`;
      const artist = data.beatmapset.artist || "Unknown Artist";
      const title = data.beatmapset.title || "Unknown Title";
      const mapper = data.beatmapset.creator || "Unknown Mapper";
      const detail = `${artist} - ${title}`;
      const respond = `${mapUrl} ${detail}`;
      const message = `[${respond}]`;
      const responseMessages = getResponseMessages();
      const respondMessage = renderResponseMessage(
        responseMessages.requestSent,
        DEFAULT_RESPONSE_MESSAGES.requestSent,
        {
          username,
          requester: username,
          beatmap_id: data.id,
          beatmapset_id: data.beatmapset.id,
          mods: reqMods,
          artist,
          artist_unicode: data.beatmapset.artist_unicode,
          title,
          title_unicode: data.beatmapset.title_unicode,
          mapper,
          version: data.version,
          url: mapUrl,
          star_rating: data.difficulty_rating,
          length: Number.isFinite(data.total_length)
            ? `${Math.floor(data.total_length / 60)}:${String(
                Math.floor(data.total_length % 60),
              ).padStart(2, "0")}`
            : "",
          total_length: data.total_length,
          bpm: data.bpm,
          cs: data.cs,
          hp: data.drain,
          od: data.accuracy,
          ar: data.ar,
        },
      );

      if (sendToChat) {
        const client = getClient();
        const users = getUsers();
        if (!client || !users) {
          cLog("BanchoJS client not ready.");
          const response = {
            status: "error",
            message: "BanchoJS not connected. Please login first.",
          };
          return response;
        }

        const banchoMessage = new banchojs.OutgoingBanchoMessage(
          client,
          users,
          `${username} => [${reqMods}] ${message}`,
        );
        await banchoMessage.send();
      }

      successTemplate(username, detail, mapper, reqMods, mapUrl);

      historyRequest(username, detail, mapper, reqMods, mapUrl);
      try {
        const historyEntry = saveRequestHistory({
          data,
          requester: username,
          mods: reqMods,
          url: mapUrl,
        });
        try {
          publishRequestEvent({
            ...historyEntry,
            displayDateTime: formatRequestDateTime(historyEntry.requestedAt),
          });
        } catch (error) {
          cWarn(
            "Failed to publish live request history:",
            error?.message || error,
          );
        }
      } catch (error) {
        cWarn("Failed to save JSON request history:", error?.message || error);
      }

      const response = {
        status: "success",
        message: respondMessage,
        data: data,
      };

      return response;
    } catch (e) {
      cWarn("Failed to send message:", e?.message || e);
      const response = {
        status: "error",
        message: "Failed to send message.",
      };
      return response;
    }
  } catch (error) {
    cWarn("Failed to send request:", error?.message || error);
    const response = {
      status: "error",
      message: "Failed to send request.",
    };
    return response;
  }
};

module.exports = { sendRequest };
