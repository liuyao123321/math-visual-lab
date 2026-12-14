import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { TutorNavigation } from "./tutor-navigation";

afterEach(cleanup);

it("links directly to the composer without opening a mode chooser on hover or focus", () => {
  const { rerender } = render(<TutorNavigation active={false} />);
  const link = screen.getByRole("link", { name: "智能答疑" });
  expect(link).toHaveAttribute("href", "/solve");
  expect(link).not.toHaveAttribute("aria-current");
  fireEvent.pointerEnter(link);
  link.focus();
  fireEvent.keyDown(link, { key: "ArrowDown" });
  expect(link).not.toHaveAttribute("aria-expanded");
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.queryByText("简洁答疑")).not.toBeInTheDocument();
  rerender(<TutorNavigation active />);
  expect(link).toHaveAttribute("aria-current", "page");
});
