import React, { useState } from "react";
import "./HomePage.css";
import HeadBanner from "../components/home-page/HeadBanner";
import PageFooter from "../components/home-page/PageFooter";

function HomePage() {
  return (
    <div>
      <HeadBanner />
      <div className="home-body">
        <div className="welcome">Welcome to Hefty WWII Maps</div>
        <div className="welcome-container">
          <div className="welcome-desc">
            This site is a personal project by Caleb Hefty intended to help
            visitors gain a better understanding of the Second World War through
            interactive maps.
          </div>
        </div>
        <div className="maps-header">Maps:</div>
        <a className="map-panel" href="/maps/kamikaze-hits">
          <img
            className="map-icon"
            src="https://upload.wikimedia.org/wikipedia/commons/b/b6/USS_Bunker_Hill_hit_by_two_Kamikazes.jpg"
          />
          <div className="map-label">
            <div className="map-title">Kamikaze Hits on Allied Ships</div>
            <div className="map-desc">
              From October 1944 until the end of the war in August 1945, the
              Japanese military used suicide aircraft tactics against Allied
              ships in the Pacific. Out of many thousand of these kamikaze
              attacks that were launched, approximately 400 landed a hit on
              their intended target. This map gives the location and details of
              these instances where a kamikaze attack succesfully damaged a
              ship.
            </div>
          </div>
        </a>

        <a className="map-panel" href="/maps/ship-timeline">
          <img
            className="map-icon"
            src="https://upload.wikimedia.org/wikipedia/commons/8/87/USS_Enterprise_%28CV-6%29_in_Puget_Sound%2C_September_1945.jpg"
          />
          <div className="map-label">
            <div className="map-title">USS Enterprise (CV-6) Timeline</div>
            <div className="map-desc">
              The USS Enterprise was the most decorated U.S. Navy ship of the
              war, earning 20 battle stars. She participated in nearly every
              major naval battle of the theater, from the attack on Pearl Harbor
              through the invasion of Okinawa. This map displays the ship's
              location from April 1942 until the Japanese surrender in September
              1945 based on War Diary records kept by the ship's crew.
            </div>
          </div>
        </a>
        <div className="more-maps">More maps coming soon.</div>
        <div className="spacer" />
      </div>
      <PageFooter />
    </div>
  );
}
export default HomePage;
