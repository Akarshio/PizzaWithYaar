import {
  NextRequest,
  NextResponse,
} from "next/server";


// ============================================================
// MIDDLEWARE
//
// IMPORTANT:
// Browser sessionStorage is NOT available inside Next.js
// middleware.
//
// Admin authentication is handled by:
// 
// sessionStorage
//      ↓
// X-Admin-Session
//      ↓
// Next.js backend proxy
//      ↓
// Express admin middleware
//      ↓
// MongoDB AdminSession
//
// Therefore middleware must NOT check cookies here.
// ============================================================

export function middleware(
  request: NextRequest
) {

  const pathname =
    request.nextUrl.pathname;


  // ==========================================================
  // PUBLIC ROUTES
  // ==========================================================

  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api/auth")
  ) {

    return NextResponse.next();

  }


  // ==========================================================
  // ADMIN ROUTES
  //
  // DO NOT CHECK SESSION STORAGE / COOKIE HERE.
  //
  // sessionStorage is only available in the browser.
  // ==========================================================

  if (
    pathname.startsWith("/admin")
  ) {

    return NextResponse.next();

  }


  // ==========================================================
  // EVERYTHING ELSE
  // ==========================================================

  return NextResponse.next();

}


// ============================================================
// MATCHER
// ============================================================

export const config = {

  matcher: [

    "/admin/:path*",

    "/login",

    "/api/auth/:path*",

  ],

};