import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import HomePage from "./pages/HomePage";
import KamikazeMap from "./pages/KamikazeMap";
import ShipTimelineMap from "./pages/ShipTimelineMap";
import Page404 from "./pages/Page404";
function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/maps/kamikaze-hits" element={<KamikazeMap />} />
        <Route
          path="/kamikazehits"
          element={<Navigate to="/maps/kamikaze-hits" replace />}
        />
        <Route path="/maps/ship-timeline" element={<ShipTimelineMap />} />
        <Route path="*" element={<Page404 />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
