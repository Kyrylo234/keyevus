import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoNewsEvents } from "@/data/demoNews";
import { LocationPanel } from "./LocationPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("moves focus into an open story and restores it on Escape", () => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const event = demoNewsEvents[1]!;
  function ReadingExample() {
    const [open, setOpen] = useState(false);
    return <>
      <button onClick={() => setOpen(true)}>Open sample story</button>
      {open && <LocationPanel selectedEvent={event} onClose={() => setOpen(false)} />}
    </>;
  }

  render(<ReadingExample />);
  const trigger = screen.getByRole("button", { name: "Open sample story" });
  trigger.focus();
  fireEvent.click(trigger);
  const close = screen.getByRole("button", { name: "Close briefing" });
  expect(document.activeElement).toBe(close);
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByRole("button", { name: "Close briefing" })).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
