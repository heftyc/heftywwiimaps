import { useState, useEffect } from "react";
import moment from "moment";
import rewindImage from "../../assets/images/icons/rewind.svg";
import fastForwardImage from "../../assets/images/icons/fast-forward.svg";
import playImage from "../../assets/images/icons/play.svg";
import pauseImage from "../../assets/images/icons/pause.svg";
import stepForwardImage from "../../assets/images/icons/step-forward.svg";
import stepBackImage from "../../assets/images/icons/step-back.svg";
import "./Timeline.css";

const SPEED_MULTIPLIERS = [1, 2, 4, 0.25, 0.5];

/**startDate: js Date for the start of the timeline.
 * maxDateNum: integer - total number of days on the timeline
 */
const Timeline = ({
  startDate,
  currentDateNum,
  setCurrentDateNum,
  maxDateNum,
  advancing: controlledAdvancing,
  setAdvancing: setControlledAdvancing,
  speedMultiplier: controlledSpeedMultiplier,
  setSpeedMultiplier: setControlledSpeedMultiplier,
  intervalMs = 200,
}) => {
  const [internalAdvancing, setInternalAdvancing] = useState(false);
  const advancing =
    controlledAdvancing !== undefined ? controlledAdvancing : internalAdvancing;
  const setAdvancing = setControlledAdvancing ?? setInternalAdvancing;
  const [internalSpeedMultiplier, setInternalSpeedMultiplier] = useState(1);
  const speedMultiplier =
    controlledSpeedMultiplier !== undefined
      ? controlledSpeedMultiplier
      : internalSpeedMultiplier;
  const setSpeedMultiplier =
    setControlledSpeedMultiplier ?? setInternalSpeedMultiplier;
  const [dateNum, setDateNum] = useState(maxDateNum);

  const initialCurrentDate = new Date(startDate);
  initialCurrentDate.setDate(startDate.getDate() + maxDateNum);
  const [currentDate, setCurrentDate] = useState(initialCurrentDate);

  useEffect(() => {
    setDateNum(currentDateNum);
    const newDate = new Date(startDate);
    newDate.setDate(startDate.getDate() + currentDateNum);
    setCurrentDate(newDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentDateNum]);

  const updateDateNum = (value) => {
    if (value <= maxDateNum && value >= 0) {
      setCurrentDateNum(value);
      setDateNum(value);

      const newDate = new Date(startDate);
      newDate.setDate(startDate.getDate() + value);
      setCurrentDate(newDate);
    }
  };

  const handleFastForward = () => {
    updateDateNum(maxDateNum);
    setAdvancing(false);
  };

  const handleRewind = () => {
    updateDateNum(0);
    setAdvancing(false);
  };

  const handleStepForward = () => {
    updateDateNum(dateNum + 1);
    setAdvancing(false);
  };

  const handleStepBack = () => {
    updateDateNum(dateNum - 1);
    setAdvancing(false);
  };

  const handlePlayPause = () => {
    if (!advancing && dateNum == maxDateNum) {
      updateDateNum(0);
      setAdvancing(true);
    } else {
      setAdvancing(!advancing);
    }
  };

  const handleSpeedCycle = () => {
    const currentIndex = SPEED_MULTIPLIERS.indexOf(speedMultiplier);
    const nextIndex = (currentIndex + 1) % SPEED_MULTIPLIERS.length;
    setSpeedMultiplier(SPEED_MULTIPLIERS[nextIndex]);
  };

  const handleSliderChange = (event) => {
    updateDateNum(parseInt(event.target.value));
  };

  const effectiveIntervalMs = intervalMs / speedMultiplier;

  useEffect(() => {
    let intervalId;
    if (advancing && dateNum < maxDateNum) {
      intervalId = setInterval(() => {
        updateDateNum(dateNum + 1);
      }, effectiveIntervalMs);
    } else {
      setAdvancing(false);
    }

    return () => clearInterval(intervalId);
  }, [advancing, dateNum, maxDateNum, effectiveIntervalMs]);

  return (
    <div className="timeline">
      <input
        className="timeline-slider"
        type="range"
        min="0"
        max={maxDateNum}
        step="1"
        value={currentDateNum}
        onChange={handleSliderChange}
      ></input>
      <div className="timeline-dates">
        <div className="timeline-from-date">
          <div>{moment(startDate).format("MMMM Do, YYYY")}</div>
        </div>
        <div className="timeline-text-divide">to</div>
        <div className="timeline-to-date">
          <div>{moment(currentDate).format("MMMM Do, YYYY")}</div>
        </div>
      </div>
      <div className="timeline-buttons">
        <button className="timeline-rewind" onClick={handleRewind}>
          <img src={rewindImage} />
        </button>

        <button className="timeline-step-back" onClick={handleStepBack}>
          <img src={stepBackImage} />
        </button>

        <button className="timeline-play-pause" onClick={handlePlayPause}>
          <img src={advancing ? pauseImage : playImage} />
        </button>

        <button className="timeline-step-forward" onClick={handleStepForward}>
          <img src={stepForwardImage} />
        </button>

        <button className="timeline-fast-forward" onClick={handleFastForward}>
          <img src={fastForwardImage} />
        </button>

        <button
          className="timeline-speed"
          onClick={handleSpeedCycle}
          title="Change playback speed"
          aria-label={`Playback speed ${speedMultiplier}x`}
        >
          {speedMultiplier}x
        </button>
      </div>
    </div>
  );
};
export default Timeline;
