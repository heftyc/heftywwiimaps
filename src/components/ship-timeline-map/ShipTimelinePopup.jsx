import "./ShipTimelinePopup.css";

const ShipTimelinePopup = ({ date, time, timeZone, description }) => (
  <div className="ship-timeline-popup">
    <div className="ship-timeline-popup-date-label">Date</div>
    <div className="ship-timeline-popup-date-value">{date || "Unknown"}</div>
    {(time || timeZone) && (
      <div className="ship-timeline-popup-time">
        <div className="ship-timeline-popup-date-label">Time</div>
        <div className="ship-timeline-popup-time-value">
          {time || "Unknown"}
          {timeZone ? ` (${timeZone})` : ""}
        </div>
      </div>
    )}
    {description && (
      <div className="ship-timeline-popup-description">
        <div className="ship-timeline-popup-date-label">Description</div>
        <div className="ship-timeline-popup-description-value">
          {description}
        </div>
      </div>
    )}
  </div>
);

export default ShipTimelinePopup;
