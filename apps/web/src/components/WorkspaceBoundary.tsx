"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { workspacePaths } from "../lib/businessNavigation";
import { PortalLoading } from "./PortalLoading";

const WorkspaceFrame = dynamic(() => import("./WorkspaceFrame"), {
  loading: () => <PortalLoading />,
});

export function WorkspaceBoundary({ children }: { children: ReactNode }) {
  const path = usePathname()?.replace(/\/$/, "") ?? "";
  return workspacePaths.has(path) ? <WorkspaceFrame>{children}</WorkspaceFrame> : <>{children}</>;
}
