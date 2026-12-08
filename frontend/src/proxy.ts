// Next.js 16 proxy (formerly middleware): no session cookie -> /login.
// The API validates the session itself; this only stops unauthenticated page loads.
import { NextResponse, type NextRequest } from "next/server";

export function proxy(req: NextRequest) {
  const hasSession = req.cookies.has("sid");
  const { pathname } = req.nextUrl;
  if (pathname === "/login") {
    // ?expired=1 means the API already rejected this cookie: show the form, don't bounce back.
    const expired = req.nextUrl.searchParams.has("expired");
    return hasSession && !expired ? NextResponse.redirect(new URL("/dashboard", req.url)) : NextResponse.next();
  }
  if (!hasSession) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
