"use client";
/** Runs while the page is parsed. React warns about scripts it renders in the browser, hence the inert type there. */
export const InlineScript = ({ html }: { html: string }) => (
  <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />
);
