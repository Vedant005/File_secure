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
            <Route path="/notes" element={<NotesPage />} />
            <Route path="/verify" element={<VerifyPage />} />
            <Route path="/my-drops" element={<MyDropsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
