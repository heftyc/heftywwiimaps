import { useState, useEffect } from "react";
import NavBar from "../components/NavBar";
import Timeline from "../components/timeline/Timeline.jsx";
import ShipTimelineMapCanvas from "../components/ship-timeline-map/ShipTimelineMapCanvas.jsx";

const TIMELINE_INTERVAL_MS = 300;

function ShipTimelineMap() {
  const [maxDateNum] = useState(1251);
  const [currentDateNum, setCurrentDateNum] = useState(maxDateNum);
  const [advancing, setAdvancing] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, []);

  return (
    <div style={{ maxHeight: "100vh" }}>
      <NavBar
        pageTitle="USS Enterprise (CV-6) Timeline Map"
        onButtonClicked={() => {}}
      />
      <Timeline
        startDate={new Date("1942-04-01")}
        maxDateNum={maxDateNum}
        currentDateNum={currentDateNum}
        setCurrentDateNum={setCurrentDateNum}
        advancing={advancing}
        setAdvancing={setAdvancing}
        speedMultiplier={speedMultiplier}
        setSpeedMultiplier={setSpeedMultiplier}
        intervalMs={TIMELINE_INTERVAL_MS}
      />
      <ShipTimelineMapCanvas
        currentDateNum={currentDateNum}
        setCurrentDateNum={setCurrentDateNum}
        advancing={advancing}
        intervalMs={TIMELINE_INTERVAL_MS / speedMultiplier}
        onPauseTimeline={() => setAdvancing(false)}
      />
    </div>
  );
}

export default ShipTimelineMap;
