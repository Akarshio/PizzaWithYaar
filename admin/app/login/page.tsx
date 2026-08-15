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

    <main className="min-h-screen bg-zinc-950 px-6">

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


            <p className="text-sm font-medium tracking-wide text-pink-400">
              PIZZA WITH YAAR
            </p>


            <h1 className="mt-2 text-center text-3xl font-bold text-white">
              Admin Login
            </h1>


            <p className="mt-2 text-center text-sm text-zinc-400">
              Sign in to manage your counter.
            </p>

          </div>


          {/* ==================================================
              FORM
          ================================================== */}

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 shadow-2xl">

            <form
              onSubmit={
                handleSubmit
              }
              className="space-y-5"
            >


              {/* EMAIL */}

              <div>

                <label className="mb-2 block text-sm font-medium text-zinc-300">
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
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-3 text-white outline-none focus:border-pink-500"
                  autoComplete="username"
                />

              </div>


              {/* PASSWORD */}

              <div>

                <label className="mb-2 block text-sm font-medium text-zinc-300">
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
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-800 px-4 py-3 text-white outline-none focus:border-pink-500"
                  autoComplete="current-password"
                />

              </div>


              {/* ERROR */}

              {error && (

                <div className="rounded-xl border border-red-900 bg-red-950/50 px-4 py-3 text-sm text-red-300">

                  {error}

                </div>

              )}


              {/* BUTTON */}

              <button
                type="submit"
                disabled={
                  loading
                }
                className="w-full rounded-xl bg-pink-600 px-4 py-3 font-semibold text-white transition hover:bg-pink-500 disabled:cursor-not-allowed disabled:opacity-60"
              >

                {loading
                  ? "Signing in..."
                  : "Sign in"}

              </button>

            </form>

          </div>


          {/* FOOTER */}

          <p className="mt-6 text-center text-xs text-zinc-600">
            Pizza With Yaar · Admin Panel
          </p>

        </div>

      </div>

    </main>

  );

}