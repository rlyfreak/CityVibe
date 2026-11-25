import React from "react";
import ReactDOM from "react-dom/client";
import App from "./app/App";
import "./styles.css"; // вся дизайн-система в одном файле — проще искать

// Точка входа: монтируем приложение в <div id="root">.
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
