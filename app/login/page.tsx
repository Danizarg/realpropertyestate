"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "./actions";

const INITIAL: LoginState = { error: null };

/**
 * Owner sign-in. There is one account, so only a password is asked for —
 * it is checked on the server and exchanged for a signed session cookie.
 */
export default function LoginPage() {
  const [state, formAction, pending] = useActionState(loginAction, INITIAL);

  const inputStyle: React.CSSProperties = {
    border: "1px solid #E6E3DE",
    fontFamily: "Inter, system-ui, sans-serif",
    fontSize: 14,
    color: "#2D2C2A",
    background: "white",
    borderRadius: 2,
    width: "100%",
    padding: "12px 16px",
    outline: "none",
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F5F4F1]">
      <div className="w-full max-w-md px-8 py-12 bg-white" style={{ border: "1px solid #E6E3DE" }}>
        <div className="text-center mb-10">
          <p
            className="font-display text-sm tracking-[0.14em] uppercase text-[#111111] mb-2"
            style={{ fontFamily: "Cormorant Garamond, Georgia, serif", fontWeight: 500 }}
          >
            Real Property Estate
          </p>
          <h1
            className="font-display text-3xl"
            style={{ fontFamily: "Cormorant Garamond, Georgia, serif", color: "#111111", fontWeight: 400 }}
          >
            Owner Access
          </h1>
        </div>

        <form action={formAction} className="space-y-5">
          <div>
            <label
              htmlFor="password"
              className="block text-[11px] tracking-[0.08em] uppercase mb-2"
              style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              style={inputStyle}
            />
          </div>

          {state.error && (
            <p
              role="alert"
              className="text-[13px]"
              style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              {state.error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="w-full py-4 text-[13px] tracking-[0.08em] uppercase text-white transition-opacity hover:opacity-80 disabled:opacity-50"
            style={{ background: "#111111", borderRadius: 4, fontFamily: "Inter, system-ui, sans-serif" }}
          >
            {pending ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <div className="mt-8 text-center">
          <a
            href="/"
            className="text-[12px] transition-colors hover:text-[#111111]"
            style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
          >
            ← Back to website
          </a>
        </div>
      </div>
    </div>
  );
}
