import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.jsx";
import "../design/styles.css";
import "../design/battle.css";
import "../design/scan.css";

// The offline preview sets its own layout before loading the app.
if (import.meta.env.MODE !== "design") {
  document.documentElement.dataset.layout = "larger";
  document.documentElement.setAttribute("data-scan", "");
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
