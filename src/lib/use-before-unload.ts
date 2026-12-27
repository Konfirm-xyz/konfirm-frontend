"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Warns the user before leaving the page while an operation is in flight.
 *
 * Guards both full-page unloads (tab close, reload, URL entry) via the native
 * `beforeunload` event and in-app client-side navigation (nav link clicks,
 * `router.push`/`replace`) by intercepting link clicks and history changes
 * while the flag is true.
 */
export function useBeforeUnload(inFlight: React.MutableRefObject<boolean>) {
  const router = useRouter();
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!inFlight.current) return;
      event.preventDefault();
      event.returnValue = "";
    }

    function handleClick(event: MouseEvent) {
      if (!inFlight.current) return;
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || anchor.getAttribute("target") === "_blank") return;

      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      event.preventDefault();
      event.stopPropagation();
      const confirmed = window.confirm(
        "An operation is still in progress. Leave this page anyway?",
      );
      if (confirmed) {
        routerRef.current.push(url.pathname + url.search + url.hash);
      }
    }

    function handlePopState() {
      if (!inFlight.current) return;
      const confirmed = window.confirm(
        "An operation is still in progress. Leave this page anyway?",
      );
      if (!confirmed) {
        window.history.pushState(null, "", window.location.href);
      }
    }

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleClick, true);
    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [inFlight]);
}
