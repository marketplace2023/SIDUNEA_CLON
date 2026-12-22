import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (request.cookies.has("agd_session")) return NextResponse.next();
  const signIn = new URL("/conectarse", request.url);
  signIn.searchParams.set(
    "volver",
    request.nextUrl.pathname + request.nextUrl.search,
  );
  return NextResponse.redirect(signIn);
}
export const config = { matcher: "/app/:path*" };
