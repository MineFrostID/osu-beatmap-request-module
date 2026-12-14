const clients = new Set();

const subscribeToRequestEvents = (response) => {
  clients.add(response);
  return () => clients.delete(response);
};

const publishRequestEvent = (request) => {
  const message = `data: ${JSON.stringify(request)}\n\n`;

  for (const response of clients) {
    if (response.destroyed || response.writableEnded) {
      clients.delete(response);
      continue;
    }

    response.write(message);
  }
};

module.exports = { subscribeToRequestEvents, publishRequestEvent };
