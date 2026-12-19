import React from "react";
import ReactDOM from "react-dom/client";
import "./game/ui/kit";
import "@/components/arc/foundation.css";
import "./index.css";
import "./game/behind.css";
import "./game/p4.css";
import App from "./App";

document.documentElement.setAttribute("data-theme", "dark");   // the game is one dark island palette; Arc tokens (used inside Behind the scenes) follow it
ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);
