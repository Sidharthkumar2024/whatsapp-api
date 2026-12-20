"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { workspacePaths } from "../lib/businessNavigation";
import { PageLoadingIndicator } from "./PageLoadingIndicator";

const WorkspaceFrame = dynamic(() => import("./WorkspaceFrame"), {
  loading: () => <PageLoadingIndicator />,
});

export function WorkspaceBoundary({ children }: { children: ReactNode }) {
  const path = usePathname()?.replace(/\/$/, "") ?? "";
  return workspacePaths.has(path) ? <WorkspaceFrame>{children}</WorkspaceFrame> : <>{children}</>;
}
