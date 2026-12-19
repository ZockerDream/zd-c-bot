import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

function App() {
  const [bot, setBot] = useState<string>("prüfe …");
  useEffect(() => {
    fetch("/api/bot/health")
      .then((r) => r.json())
      .then((j) => setBot(j.ok && j.discordReady ? "verbunden" : "erreichbar, Discord nicht bereit"))
      .catch(() => setBot("nicht erreichbar"));
  }, []);
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", margin: "3rem auto", maxWidth: 640 }}>
      <h1>zd-c bot Dashboard</h1>
      <p>Grundgerüst. Anmeldung und Module folgen.</p>
      <p>Bot: {bot}</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
