import { NextResponse, type NextRequest } from "next/server";
import { getPlatformRedirect } from "./src/lib/platformRedirect";

export function proxy(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();
  const destination = getPlatformRedirect(request.headers.get("host"), request.nextUrl.pathname, request.nextUrl.searchParams);
  if (!destination) return NextResponse.next();
  const response = NextResponse.redirect(destination, 307);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  matcher: ["/((?!api/|_next/|.*\\.[^/]+$).*)"],
};
