import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";

// Route-level code splitting keeps heavy crypto/zip/QR deps out of initial bundle
const EncryptPage = lazy(() => import("./pages/EncryptPage"));
const SharePage = lazy(() => import("./pages/SharePage"));
const ReceiveDropPage = lazy(() => import("./pages/ReceiveDropPage"));
const NotesPage = lazy(() => import("./pages/NotesPage"));
const VerifyPage = lazy(() => import("./pages/VerifyPage"));
const MyDropsPage = lazy(() => import("./pages/MyDropsPage"));
const RequestDropPage = lazy(() => import("./pages/RequestDropPage"));
const ReceiveRequestPage = lazy(() => import("./pages/ReceiveRequestPage"));
const DeveloperPage = lazy(() => import("./pages/DeveloperPage"));
const AdvancedCryptoPage = lazy(() => import("./pages/AdvancedCryptoPage"));
const P2PPage = lazy(() => import("./pages/P2PPage"));
const ToolsPage = lazy(() => import("./pages/ToolsPage"));

function PageLoader() {
  return (
    <div className="card text-center text-sm text-muted">
      Loading tool...
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<EncryptPage />} />
            <Route path="/share" element={<SharePage />} />
            <Route path="/s/:token" element={<ReceiveDropPage />} />
            <Route path="/request" element={<RequestDropPage />} />
            <Route path="/r/:token" element={<ReceiveRequestPage />} />
            <Route path="/p2p" element={<P2PPage />} />
            <Route path="/tools" element={<ToolsPage />} />
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/verify" element={<VerifyPage />} />
            <Route path="/advanced" element={<AdvancedCryptoPage />} />
            <Route path="/my-drops" element={<MyDropsPage />} />
            <Route path="/developer" element={<DeveloperPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
