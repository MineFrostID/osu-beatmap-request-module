const DEFAULT_RESPONSE_MESSAGES = Object.freeze({
  beatmapNotFound: "Beatmap not found, please try another one.",
  requestSent: "Request send: [%mods%] %artist% - %title% (%url%)",
});

const MAX_RESPONSE_MESSAGE_LENGTH = 1000;

const renderResponseMessage = (template, fallback, variables) => {
  const message = typeof template === "string" && template.trim()
    ? template
    : fallback;

  return message.replace(/%([a-z][a-z0-9_]*)%/gi, (placeholder, name) => {
    const key = name.toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(variables, key)) {
      return placeholder;
    }

    const value = variables[key];
    return value === null || value === undefined ? "" : String(value);
  });
};

module.exports = {
  DEFAULT_RESPONSE_MESSAGES,
  MAX_RESPONSE_MESSAGE_LENGTH,
  renderResponseMessage,
};
