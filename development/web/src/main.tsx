import { createRoot } from "react-dom/client";
import App from "./App";
import { GameSfxProvider } from "./components/GameSfx";
import "./styles.css";
import "./objective-overrides.css";

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element not found.");
}

// The map tour has its own input and clock. Don't mount a live match or
// campaign underneath it. As with world links, room invites take priority.
const query = new URLSearchParams(location.search);
const tour = query.get("maps");
if (!query.get("room") && tour && /^[123]$/.test(tour)) {
  const start = tour === "1" ? "grove" : tour === "2" ? "hill" : "drain";
  const back = new URLSearchParams({ world: tour });
  const stage = query.get("stage");
  if (stage) back.set("stage", stage);
  void import("./campaign/trail/preview").then(({ mountPreview }) => {
    mountPreview(root, start, () => location.replace("?" + back));
  });
} else {
  createRoot(root).render(
    // Keep the launcher/dev path close to production so performance tuning is
    // measuring one render path instead of StrictMode's extra development work.
    <GameSfxProvider>
      <App />
    </GameSfxProvider>,
  );
}

import "./table-presentation.css";
import "./components/CafeFinale.css";
import "./cottage/room.css";

import "./campaign/campaign.css";
import "./campaign/collection.css";
import "./components/StarrySettings.css";
