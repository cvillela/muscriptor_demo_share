import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./ui/ui.css";
import "./app/app.css";
import { playerActions, playerEngine, usePlayerStore } from "./store/player";
import { useSongs } from "./store/songs";
import { resolver } from "./features/player/session";

// dev only: a handle for checking playback from the browser console (not in production builds)
if (import.meta.env.DEV) Object.assign(window, { __muscriptor: { playerEngine, playerActions, usePlayerStore, useSongs, resolver } });

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
