import React from "react";
import "./ShipTimelinePopup.css";

const ShipTimelinePopup = ({ date }) => (
  <div className="ship-timeline-popup">
    <div className="ship-timeline-popup-date-label">Date</div>
    <div className="ship-timeline-popup-date-value">{date || "Unknown"}</div>
  </div>
);

export default ShipTimelinePopup;
