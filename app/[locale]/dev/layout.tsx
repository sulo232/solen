import { notFound } from "next/navigation";

// One guard for every dev preview page under /dev (current and future): hidden in production
// unless owner-preview builds set SOLEN_DEV_PAGES=1. Per-page guards stay as defense in depth.
export default function DevLayout({ children }: { children: React.ReactNode }) {
  if (process.env.NODE_ENV === "production" && process.env.SOLEN_DEV_PAGES !== "1") notFound();
  return children;
}
