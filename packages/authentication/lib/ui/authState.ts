"use client";
import { createContext, useContext } from "react";
import type { SessionUser } from "../../session";

export interface AuthContextType {
  user: {
    uid: string;
    email: string | null;
    emailVerified?: boolean;
  } | null;
  isAdmin: boolean;
  isEditor: boolean;
  /** A login or logout is being applied to the page. Background session reads do not set it. */
  loading: boolean;
  /**
   * Runs `action` with the signed-in state, after the first session read when it is still pending.
   * Until then `user: null` means "unknown", so a control that depends on it stays enabled and acts through here.
   */
  afterSessionRead?: (action: (signedIn: boolean) => void) => void;
  verificationError?: string;
  logoutError?: string;
  clearVerificationError?: () => void;
  refreshSession?: () => Promise<SessionUser | null>;
  getSessionRefreshOperationId?: () => string | undefined;
  logout: () => Promise<void>;
  login: (input: {
    method: "email-password";
    action: "login" | "register";

    data: {
      email: string;
      password: string;
      challengeToken?: string | undefined;
    };
  }) => Promise<{
    success: boolean;
    error?: string;
  }>;
}

export const AuthContext = createContext<AuthContextType>({
  user: null,
  isAdmin: false,
  isEditor: false,
  loading: true,
  logout: async () => {},
  // @ts-expect-error - login is initialized in AuthProvider but context requires a valid function type
  login: null,
});

export const useAuth = () => useContext(AuthContext);

export function useAfterSessionRead(): NonNullable<AuthContextType["afterSessionRead"]> {
  const { user, afterSessionRead } = useAuth();
  return afterSessionRead ?? (action => action(user !== null));
}
