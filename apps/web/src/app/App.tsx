import { Route, HashRouter, Routes } from "react-router-dom";

import { ToastProvider } from "../components/common/Toast.js";
import { Header } from "../components/layout/Header.js";
import { ThemeProvider } from "../context/ThemeContext.js";
import { UiLanguageProvider } from "../context/UiLanguageContext.js";
import { WorkspaceProvider } from "../context/WorkspaceContext.js";
import { LandingPage } from "../pages/LandingPage.js";
import { WorkspacePage } from "../pages/WorkspacePage.js";

export function App() {
  return (
    <ThemeProvider>
      <UiLanguageProvider>
        <ToastProvider>
          <WorkspaceProvider>
            <HashRouter>
              <div className="flex min-h-screen flex-col bg-paper text-ink dark:bg-ink dark:text-paper">
                <Header />
                <div className="flex-1">
                  <Routes>
                    <Route path="/" element={<LandingPage />} />
                    <Route path="/workspace" element={<WorkspacePage />} />
                  </Routes>
                </div>
              </div>
            </HashRouter>
          </WorkspaceProvider>
        </ToastProvider>
      </UiLanguageProvider>
    </ThemeProvider>
  );
}
