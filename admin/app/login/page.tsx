"use client";

import {
  FormEvent,
  useState,
} from "react";

import {
  useRouter,
} from "next/navigation";


// ============================================================
// STORAGE KEYS
// ============================================================

const ADMIN_SESSION_KEY =
  "pwy_admin_session";

const ADMIN_USER_KEY =
  "pwy_admin_user";


// ============================================================
// LOGIN PAGE
// ============================================================

export default function LoginPage() {

  const router =
    useRouter();


  const [
    email,
    setEmail,
  ] = useState("");


  const [
    password,
    setPassword,
  ] = useState("");


  const [
    loading,
    setLoading,
  ] = useState(false);


  const [
    error,
    setError,
  ] = useState("");


  // ==========================================================
  // LOGIN
  // ==========================================================

  const handleSubmit =
    async (
      event:
        FormEvent<HTMLFormElement>
    ) => {

      event.preventDefault();


      setError("");


      if (
        !email.trim() ||
        !password
      ) {

        setError(
          "Please enter email and password."
        );

        return;

      }


      try {

        setLoading(true);


        const response =
          await fetch(
            "/api/auth/login",
            {

              method: "POST",

              headers: {
                "Content-Type":
                  "application/json",
              },

              body:
                JSON.stringify({
                  email:
                    email
                      .trim()
                      .toLowerCase(),

                  password,
                }),

            }
          );


        const data =
          await response.json();


        if (
          !response.ok
        ) {

          throw new Error(
            data?.message ??
              "Login failed"
          );

        }


        // ====================================================
        // CURRENT TAB SESSION
        // ====================================================

        const sessionId =
          data?.data?.sessionId;


        if (
          typeof sessionId !==
            "string" ||
          !sessionId
        ) {

          throw new Error(
            "Admin session could not be created"
          );

        }


        sessionStorage.setItem(
          ADMIN_SESSION_KEY,
          sessionId
        );


        sessionStorage.setItem(
          ADMIN_USER_KEY,
          JSON.stringify({
            id:
              data.data.id,

            name:
              data.data.name,

            email:
              data.data.email,

            role:
              data.data.role,

            active:
              data.data.active,
          })
        );


        router.replace(
          "/admin"
        );


        router.refresh();


      } catch (error) {

        setError(
          error instanceof Error
            ? error.message
            : "Login failed"
        );


      } finally {

        setLoading(false);

      }

    };


  return (

    <main className="min-h-screen bg-[radial-gradient(circle_at_top,#4a244f_0%,#241735_46%,#17101f_100%)] px-6">

      <div className="flex min-h-screen items-center justify-center">

        <div className="w-full max-w-md">


          {/* ==================================================
              LOGO
          ================================================== */}

          <div className="mb-8 flex flex-col items-center">

            <div className="mb-5 flex h-32 w-32 items-center justify-center">

              <img
                src="/logo.png"
                alt="Pizza With Yaar"
                className="h-full w-full object-contain"
              />

            </div>


            <p className="text-sm font-bold tracking-[0.16em] text-[#f4a6c6]">
              PIZZA WITH YAAR
            </p>


            <h1 className="mt-2 text-center text-3xl font-black tracking-tight text-[#fffafd]">
              Admin Login
            </h1>


            <p className="mt-2 text-center text-sm text-[#d5c6d6]">
              Sign in to manage your counter.
            </p>

          </div>


          {/* ==================================================
              FORM
          ================================================== */}

          <div className="rounded-3xl border border-[#654c70] bg-[#2c1d38]/95 p-8 shadow-[0_24px_80px_rgba(0,0,0,0.30)] backdrop-blur">

            <form
              onSubmit={
                handleSubmit
              }
              className="space-y-5"
            >


              {/* EMAIL */}

              <div>

                <label className="mb-2 block text-sm font-semibold text-[#eadfeb]">
                  Email
                </label>


                <input
                  type="email"
                  value={
                    email
                  }
                  onChange={(
                    event
                  ) =>
                    setEmail(
                      event.target.value
                    )
                  }
                  placeholder="admin@example.com"
                  className="w-full rounded-xl border border-[#695572] bg-[#392741] px-4 py-3 text-[#fffafd] outline-none placeholder:text-[#bcaabe] focus:border-[#cf1f68]"
                  autoComplete="username"
                />

              </div>


              {/* PASSWORD */}

              <div>

                <label className="mb-2 block text-sm font-semibold text-[#eadfeb]">
                  Password
                </label>


                <input
                  type="password"
                  value={
                    password
                  }
                  onChange={(
                    event
                  ) =>
                    setPassword(
                      event.target.value
                    )
                  }
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#695572] bg-[#392741] px-4 py-3 text-[#fffafd] outline-none placeholder:text-[#bcaabe] focus:border-[#cf1f68]"
                  autoComplete="current-password"
                />

              </div>


              {/* ERROR */}

              {error && (

                <div className="rounded-xl border border-[#8a3c4d] bg-[#4a2030]/70 px-4 py-3 text-sm text-[#ffd1d8]">

                  {error}

                </div>

              )}


              {/* BUTTON */}

              <button
                type="submit"
                disabled={
                  loading
                }
                className="w-full rounded-xl bg-[#cf1f68] px-4 py-3 font-bold text-white shadow-[0_10px_24px_rgba(207,31,104,0.24)] transition hover:bg-[#ae1555] disabled:cursor-not-allowed disabled:opacity-60"
              >

                {loading
                  ? "Signing in..."
                  : "Sign in"}

              </button>

            </form>

          </div>


          {/* FOOTER */}

          <p className="mt-6 text-center text-xs text-[#b9a6bc]">
            Pizza With Yaar · Admin Panel
          </p>

        </div>

      </div>

    </main>

  );

}