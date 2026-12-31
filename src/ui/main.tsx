import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createClient } from "./client";
import { ClientContext } from "./clientContext";
import { ToastProvider } from "./components/Toasts";
import "./styles.css";

const container = document.getElementById("root");
if (container === null) throw new Error("The page has no root element.");
// One client for the whole window; it answers with a typed failure if the bridge is missing.
const client = createClient(window.sqlsight);
createRoot(container).render(
  <StrictMode>
    <ClientContext.Provider value={client}>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ClientContext.Provider>
  </StrictMode>,
);
