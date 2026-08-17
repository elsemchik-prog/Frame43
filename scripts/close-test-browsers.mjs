const endpoints = process.argv.slice(2);

for (const endpoint of endpoints) {
  try {
    const version = await (await fetch(`${endpoint}/json/version`)).json();
    await new Promise((resolve, reject) => {
      const socket = new WebSocket(version.webSocketDebuggerUrl);
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: "Browser.close" }));
      socket.onmessage = () => {
        socket.close();
        resolve();
      };
      socket.onerror = reject;
      setTimeout(resolve, 1500);
    });
  } catch {
    // The test browser is already closed.
  }
}
