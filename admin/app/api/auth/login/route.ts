import {
  NextRequest,
  NextResponse,
} from "next/server";


// ============================================================
// BACKEND URL
// ============================================================

const getBackendUrl = (): string => {

  const backendUrl =
    process.env.BACKEND_API_URL ??
    process.env.BACKEND_URL;

  if (!backendUrl) {
    throw new Error(
      "BACKEND_API_URL is not configured"
    );
  }

  return backendUrl.replace(
    /\/+$/,
    ""
  );
};


// ============================================================
// ADMIN LOGIN
//
// Backend creates AdminSession and returns sessionId.
//
// Current tab stores sessionId in sessionStorage.
// ============================================================

export async function POST(
  request: NextRequest
) {

  try {

    const body =
      await request.json();


    const email =
      typeof body?.email === "string"
        ? body.email.trim().toLowerCase()
        : "";


    const password =
      typeof body?.password === "string"
        ? body.password
        : "";


    if (
      !email ||
      !password
    ) {

      return NextResponse.json(
        {
          success: false,

          message:
            "Email and password are required",
        },
        {
          status: 400,
        }
      );

    }


    // ========================================================
    // BACKEND
    // ========================================================

    const backendUrl =
      getBackendUrl();


    const response =
      await fetch(
        `${backendUrl}/api/admin/login`,
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",
          },

          body: JSON.stringify({
            email,
            password,
          }),

          cache: "no-store",
        }
      );


    const data =
      await response.json();


    // ========================================================
    // BACKEND LOGIN FAILED
    // ========================================================

    if (
      !response.ok
    ) {

      return NextResponse.json(
        {
          success: false,

          message:
            data?.message ??
            "Login failed",
        },
        {
          status:
            response.status,
        }
      );

    }


    // ========================================================
    // SESSION ID MUST COME FROM BACKEND
    // ========================================================

    const sessionId =
      data?.data?.sessionId;


    if (
      typeof sessionId !== "string" ||
      !sessionId
    ) {

      console.error(
        "Backend login succeeded but sessionId is missing:",
        data
      );


      return NextResponse.json(
        {
          success: false,

          message:
            "Admin session could not be created",
        },
        {
          status: 500,
        }
      );

    }


    // ========================================================
    // RETURN DATA TO CURRENT TAB
    //
    // login/page.tsx stores sessionId in sessionStorage.
    // ========================================================

    return NextResponse.json(
      {
        success: true,

        data: {
          ...data.data,

          sessionId,
        },
      }
    );


  } catch (error) {

    console.error(
      "Frontend admin login error:",
      error
    );


    return NextResponse.json(
      {
        success: false,

        message:
          "Unable to login",
      },
      {
        status: 502,
      }
    );

  }

}