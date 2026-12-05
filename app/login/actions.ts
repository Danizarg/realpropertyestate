"use server";

import { redirect } from "next/navigation";
import {
  checkPassword,
  createOwnerSession,
  destroyOwnerSession,
  isAuthConfigured,
} from "@/lib/auth/owner";

export interface LoginState {
  error: string | null;
}

/**
 * Signs the owner in. Deliberately vague on failure — the form never says
 * whether a password was close, only that it was wrong.
 */
export async function loginAction(
  _previous: LoginState,
  formData: FormData
): Promise<LoginState> {
  if (!isAuthConfigured()) {
    return {
      error: "Owner login is not configured on this deployment.",
    };
  }

  const password = String(formData.get("password") ?? "");
  if (!password) {
    return { error: "Enter your password." };
  }

  if (!checkPassword(password)) {
    // A small delay blunts brute-force attempts without needing a store.
    await new Promise((resolve) => setTimeout(resolve, 600));
    return { error: "Incorrect password." };
  }

  await createOwnerSession();
  redirect("/dashboard");
}

export async function logoutAction(): Promise<void> {
  await destroyOwnerSession();
  redirect("/login");
}
