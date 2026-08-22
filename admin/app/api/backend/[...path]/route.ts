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
// ROUTE CONTEXT
// ============================================================

type RouteContext = {
  params: Promise<{
    path: string[];
  }>;
};


// ============================================================
// SESSION HEADER
// ============================================================

const ADMIN_SESSION_HEADER =
  "x-admin-session";


// ============================================================
// PROXY HANDLER
// ============================================================

const handler = async (
  request: NextRequest,
  context: RouteContext
): Promise<NextResponse> => {
  try {
    const {
      path,
    } = await context.params;

    const backendUrl =
      getBackendUrl();

    // ==========================================================
    // BUILD TARGET URL
    //
    // /api/backend/api/orders/admin
    //
    // becomes:
    //
    // BACKEND_URL/api/orders/admin
    // ==========================================================

    const targetUrl =
      `${backendUrl}/${path
        .map(
          (segment) =>
            encodeURIComponent(
              segment
            )
        )
        .join("/")}${request.nextUrl.search}`;

    // ==========================================================
    // CURRENT ADMIN SESSION
    // ==========================================================

    const sessionId =
      request.headers.get(
        ADMIN_SESSION_HEADER
      );

    // ==========================================================
    // BUILD BACKEND HEADERS
    // ==========================================================

    const headers =
      new Headers();

    const contentType =
      request.headers.get(
        "content-type"
      );

    if (contentType) {
      headers.set(
        "Content-Type",
        contentType
      );
    }

    const accept =
      request.headers.get(
        "accept"
      );

    if (accept) {
      headers.set(
        "Accept",
        accept
      );
    }

    // ==========================================================
    // FORWARD ADMIN SESSION
    // ==========================================================

    if (sessionId) {
      headers.set(
        ADMIN_SESSION_HEADER,
        sessionId
      );
    }

    // ==========================================================
    // FORWARD AUTHORIZATION
    // ==========================================================

    const authorization =
      request.headers.get(
        "authorization"
      );

    if (authorization) {
      headers.set(
        "Authorization",
        authorization
      );
    }

    // ==========================================================
    // REQUEST BODY
    // ==========================================================

    let body:
      | string
      | undefined;

    if (
      request.method !==
        "GET" &&
      request.method !==
        "HEAD"
    ) {
      body =
        await request.text();
    }

    // ==========================================================
    // CALL EXPRESS BACKEND
    // ==========================================================

    const response =
      await fetch(
        targetUrl,
        {
          method:
            request.method,

          headers,

          body,

          cache:
            "no-store",
        }
      );

    // ==========================================================
    // FORWARD RESPONSE
    // ==========================================================

    const responseBody =
      await response.arrayBuffer();

    const responseHeaders =
      new Headers();

    const responseContentType =
      response.headers.get(
        "content-type"
      );

    if (responseContentType) {
      responseHeaders.set(
        "Content-Type",
        responseContentType
      );
    }

    const contentDisposition =
      response.headers.get(
        "content-disposition"
      );

    if (contentDisposition) {
      responseHeaders.set(
        "Content-Disposition",
        contentDisposition
      );
    }

    return new NextResponse(
      responseBody,
      {
        status:
          response.status,

        statusText:
          response.statusText,

        headers:
          responseHeaders,
      }
    );
  } catch (error) {
    console.error(
      "Backend proxy error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          "Unable to reach backend",
      },
      {
        status: 502,
      }
    );
  }
};


// ============================================================
// HTTP METHODS
// ============================================================

export {
  handler as GET,
  handler as POST,
  handler as PATCH,
  handler as PUT,
  handler as DELETE,
};