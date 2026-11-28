import { describe, expect, it } from "vitest";
import { countryAt, getSelectedCountryHighlight } from "./country-highlights";

describe("news globe country highlights", () => {
  it.each([
    ["Kyiv", 50.45, 30.52],
    ["Simferopol", 44.95, 34.10],
    ["Kerch", 45.36, 36.47],
    ["Donetsk", 48.00, 37.80],
    ["Luhansk", 48.58, 39.30],
  ])("maps %s to Ukraine", (_, latitude, longitude) => {
    expect(countryAt(latitude, longitude)?.id).toBe("UKR");
  });

  it("separates neighbouring countries and leaves open water clear", () => {
    expect(countryAt(55.75, 37.62)?.id).toBe("RUS");
    expect(countryAt(42.5, 34)).toBeUndefined();
  });

  it("returns only the open event’s country and clears it on close", () => {
    const events = [
      { id: "crimea", location: { name: "Simferopol", country: "Ukraine", latitude: 44.95, longitude: 34.10 } },
      { id: "donbas", location: { name: "Donetsk", country: "Ukraine", latitude: 48, longitude: 37.8 } },
      { id: "water", location: { name: "Black Sea", country: "", latitude: 42.5, longitude: 34 } },
    ];
    expect(getSelectedCountryHighlight(events, "donbas").map(({ id }) => id)).toEqual(["UKR"]);
    expect(getSelectedCountryHighlight(events, null)).toEqual([]);
    expect(getSelectedCountryHighlight(events, "water")).toEqual([]);
    expect(getSelectedCountryHighlight(events.slice(0, 1), "donbas")).toEqual([]);
  });
});
