import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import "./App.css";
import { AuthProvider } from "./contexts/AuthContext.jsx";

const LandingPage = lazy(() => import("./pages/LandingPage.jsx"));
const Authentication = lazy(() => import("./pages/Authentication.jsx"));
const Home = lazy(() => import("./pages/Home.jsx"));
const History = lazy(() => import("./pages/History.jsx"));
const Profile = lazy(() => import("./pages/Profile.jsx"));
const VideoMeet = lazy(() => import("./pages/VideoMeet.jsx"));
const MeetingVault = lazy(() => import("./pages/MeetingVault.jsx"));
const Legal = lazy(() => import("./pages/Legal.jsx"));

function RouteFallback() {
  return (
    <div
      style={{
        minHeight: "100dvh",
        width: "100%",
        backgroundColor: "#0b0c0e",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#9ca3af",
        fontFamily: "Inter, -apple-system, sans-serif",
        fontSize: "0.875rem",
      }}
    >
      Loading NexusMeet...
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth" element={<Authentication />} />
          <Route path="/home" element={<Home />} />
          <Route path="/history" element={<History />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/privacy" element={<Legal tab="privacy" />} />
          <Route path="/terms" element={<Legal tab="terms" />} />
          <Route path="/vault/:roomId" element={<MeetingVault />} />
          <Route path="/meeting/:meetingCode" element={<VideoMeet />} />
          <Route path="/:meetingCode" element={<VideoMeet />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  );
}

export default App;
