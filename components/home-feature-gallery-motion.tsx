"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

const pixelsPerSecond = 48;
const manualScrollIdleMs = 700;

export function HomeFeatureGalleryMotion({ children }: { children: ReactNode }) {
  const sectionRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const pauseForManualScroll = useRef<(() => void) | null>(null);

  function scrollByCard(direction: -1 | 1) {
    const rail = railRef.current;
    const first = trackRef.current?.querySelector<HTMLElement>(".feature-gallery-card");
    const next = first?.nextElementSibling as HTMLElement | null | undefined;
    if (!rail || !first || !next) return;
    pauseForManualScroll.current?.();
    const stride = next.offsetLeft - first.offsetLeft;
    const end = rail.scrollWidth - rail.clientWidth;
    const from = rail.scrollLeft;
    const target = direction === -1 && from <= 1 ? end
      : direction === 1 && from >= end - 1 ? 0
      : from + direction * stride;
    rail.scrollTo({
      left: target,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  useEffect(() => {
    const section = sectionRef.current;
    const rail = railRef.current;
    const track = trackRef.current;
    const original = track?.querySelector<HTMLElement>(".feature-gallery-group");
    if (!section || !rail || !track || !original || typeof track.animate !== "function" ||
        typeof IntersectionObserver !== "function") return;

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const listeners = new AbortController();
    const { signal } = listeners;
    let visible = false;
    let hovered = rail.matches(":hover") && window.matchMedia("(hover: hover)").matches;
    let touchPointer: number | null = null;
    let scrollIdleTimer: number | undefined;
    let period = 0;
    let animation: Animation | null = null;

    const handOffToNativeScroll = () => {
      if (!animation) return;
      const animatedOffset = Number(animation.currentTime) * pixelsPerSecond / 1000 % period;
      animation.cancel();
      animation = null;
      rail.scrollLeft += animatedOffset;
    };

    const syncMotion = () => {
      const animate = visible && !document.hidden && !preference.matches;
      if (!animate || hovered || touchPointer !== null || scrollIdleTimer !== undefined ||
          section.matches(":focus-within") || period <= 0) {
        handOffToNativeScroll();
        return;
      }
      if (animation) return;

      // Match the native scroll offset before handing movement back to the browser animation.
      const position = Math.max(0, rail.scrollLeft) % period;
      rail.scrollLeft = 0;
      animation = track.animate(
        [{ transform: "translateX(0)" }, { transform: `translateX(${-period}px)` }],
        { duration: period / pixelsPerSecond * 1000, iterations: Infinity },
      );
      animation.currentTime = position / pixelsPerSecond * 1000;
    };

    const measure = () => {
      const width = original.getBoundingClientRect().width;
      if (width !== period) {
        handOffToNativeScroll();
        period = width;
      }
      syncMotion();
    };

    const syncPreference = () => {
      if (preference.matches && period > 0) {
        handOffToNativeScroll();
        rail.scrollLeft %= period;
      }
      section.toggleAttribute("data-loop-ready", !preference.matches);
      measure();
    };

    function handlePointerEnter(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      hovered = true;
      syncMotion();
    }

    function handlePointerLeave() {
      hovered = false;
      syncMotion();
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      touchPointer = event.pointerId;
      syncMotion();
    }

    const waitForScrollIdle = () => {
      window.clearTimeout(scrollIdleTimer);
      scrollIdleTimer = window.setTimeout(() => {
        scrollIdleTimer = undefined;
        syncMotion();
      }, manualScrollIdleMs);
      syncMotion();
    };
    pauseForManualScroll.current = waitForScrollIdle;

    function handlePointerEnd(event: PointerEvent) {
      if (event.pointerId !== touchPointer) return;
      touchPointer = null;
      waitForScrollIdle();
    }

    function handleWheel(event: WheelEvent) {
      if (event.deltaX || (event.shiftKey && event.deltaY)) waitForScrollIdle();
    }

    function handleScroll() {
      if (scrollIdleTimer !== undefined) waitForScrollIdle();
    }

    const handleFocusIn = (event: FocusEvent) => {
      if (!animation) return;
      syncMotion();
      if (event.target instanceof HTMLAnchorElement) {
        event.target.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    };
    const handleFocusOut = () => queueMicrotask(syncMotion);

    const galleryObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncMotion();
    }, { threshold: 0.15 });
    const sizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    galleryObserver.observe(rail);
    sizeObserver?.observe(original);
    preference.addEventListener("change", syncPreference, { signal });
    document.addEventListener("visibilitychange", syncMotion, { signal });
    rail.addEventListener("pointerenter", handlePointerEnter, { signal });
    rail.addEventListener("pointerleave", handlePointerLeave, { signal });
    rail.addEventListener("pointerdown", handlePointerDown, { signal });
    window.addEventListener("pointerup", handlePointerEnd, { signal });
    window.addEventListener("pointercancel", handlePointerEnd, { signal });
    rail.addEventListener("wheel", handleWheel, { passive: true, signal });
    rail.addEventListener("scroll", handleScroll, { passive: true, signal });
    section.addEventListener("focusin", handleFocusIn, { signal });
    section.addEventListener("focusout", handleFocusOut, { signal });
    syncPreference();

    return () => {
      visible = false;
      pauseForManualScroll.current = null;
      handOffToNativeScroll();
      window.clearTimeout(scrollIdleTimer);
      galleryObserver.disconnect();
      sizeObserver?.disconnect();
      listeners.abort();
      section.removeAttribute("data-loop-ready");
    };
  }, []);

  return (
    <section ref={sectionRef} className="home-feature-gallery" aria-labelledby="home-feature-heading">
      <div className="feature-gallery-header">
        <h2 id="home-feature-heading" className="feature-gallery-heading">学习工具</h2>
        <div className="feature-gallery-controls" role="group" aria-label="学习工具滚动控制">
          <button type="button" aria-label="上一张卡片" aria-controls="home-feature-rail" onClick={() => scrollByCard(-1)}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" aria-label="下一张卡片" aria-controls="home-feature-rail" onClick={() => scrollByCard(1)}><ChevronRight aria-hidden="true" /></button>
        </div>
      </div>
      <div
        ref={railRef}
        id="home-feature-rail"
        className="feature-gallery-rail"
        tabIndex={0}
        role="group"
        aria-label="横向浏览学习工具"
        onMouseDown={(event) => {
          // Duplicate links remain clickable without taking focus away from the real links.
          if (event.button === 0 && (event.target as Element).closest("[data-loop-copy] a")) {
            event.preventDefault();
          }
        }}
      >
        <div ref={trackRef} className="feature-gallery-track">{children}</div>
      </div>
    </section>
  );
}
