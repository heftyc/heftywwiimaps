import React, { useRef, useEffect, useState } from "react";
import "./NavBar.css";
import siteLogo from "../assets/images/war-maps-logo.png";
function NavBar({ onButtonClicked, pageTitle = "Kamikaze Hits on Allied Ships" }) {
  const [buttonText, setButtonText] = useState("About This Map");

  const handleButtonClicked = () => {
    onButtonClicked();
    setButtonText((prevText) =>
      prevText === "About This Map" ? "Hide About This Map" : "About This Map"
    );
  };

  const isOpen = buttonText !== "About This Map";

  return (
    <header className="navBar">
      <div className="page-title">
        <a href="/" className="home-link">
          <img className="site-logo" src={siteLogo} alt="Hefty WWII Maps home" />
        </a>
        <span className="page-title-text">{pageTitle}</span>
      </div>
      <button
        type="button"
        className={`about${isOpen ? " is-active" : ""}`}
        aria-pressed={isOpen}
        onClick={handleButtonClicked}
      >
        {buttonText}
      </button>
    </header>
  );
}
export default NavBar;
