import {
  NextRequest,
  NextResponse,
} from "next/server";


// ============================================================
// ADMIN LOGOUT
//
// Current tab sends:
// X-Admin-Session: <sessionId>
//
// We forward that session ID to the backend.
//
// Backend deletes ONLY that session.
//
// Therefore:
//
// Tab 1 -> Owner logout
// Tab 2 -> Manager remains logged in
// ============================================================


export async function POST(
  request: NextRequest
) {

  try {

    // ========================================================
    // CURRENT TAB SESSION
    // ========================================================

    const sessionId =
      request.headers.get(
        "x-admin-session"
      );


    if (
      !sessionId ||
      !sessionId.trim()
    ) {

      return NextResponse.json(
        {
          success: true,
        }
      );

    }


    // ========================================================
    // BACKEND URL
    // ========================================================

    const backendUrl =
      process.env.BACKEND_URL ??
      "http://localhost:5000";


    // ========================================================
    // SEND LOGOUT TO BACKEND
    // ========================================================

    const backendResponse =
      await fetch(
        `${backendUrl}/api/admin/logout`,
        {
          method: "POST",

          headers: {
            "X-Admin-Session":
              sessionId.trim(),
          },

          cache:
            "no-store",
        }
      );


    // ========================================================
    // BACKEND RESPONSE
    // ========================================================

    let backendData:
      unknown = null;


    try {

      backendData =
        await backendResponse.json();

    } catch {

      backendData = null;

    }


    if (
      !backendResponse.ok
    ) {

      return NextResponse.json(
        {
          success: false,

          message:
            (
              backendData as {
                message?: string;
              } | null
            )?.message ??
            "Logout failed",
        },
        {
          status:
            backendResponse.status,
        }
      );

    }


    return NextResponse.json(
      {
        success: true,
      }
    );


  } catch (error) {

    console.error(
      "Admin logout error:",
      error
    );


    return NextResponse.json(
      {
        success: false,

        message:
          "Unable to logout",
      },
      {
        status: 500,
      }
    );

  }

}