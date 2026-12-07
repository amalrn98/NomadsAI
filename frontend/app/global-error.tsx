"use client";

import { useEffect } from "react";

/**
 * Last-resort boundary for errors in the root layout. It replaces the whole
 * document and does not load globals.css, so it uses inline styles only.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#060912",
          color: "#EAF0FA",
          fontFamily: "system-ui, sans-serif",
          padding: "1.5rem",
        }}
      >
        <title>NomadsAI: something went wrong</title>
        <main role="alert" style={{ maxWidth: "32rem" }}>
          <h1 style={{ fontSize: "2rem", margin: 0 }}>NomadsAI hit an error</h1>
          <p style={{ opacity: 0.75, lineHeight: 1.5 }}>Reload the page to continue. Your saved plan is still in this browser.</p>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", marginTop: "1.5rem" }}>
            <button
              type="button"
              onClick={() => retry()}
              style={{ background: "#FFC533", color: "#060912", border: 0, borderRadius: 999, padding: "0.75rem 1.25rem", fontWeight: 600, cursor: "pointer" }}
            >
              Try again
            </button>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full reload is the point here */}
            <a href="/" style={{ color: "#EAF0FA", padding: "0.75rem 1.25rem" }}>
              Go to home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
