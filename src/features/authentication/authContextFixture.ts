import type { AuthContextType } from "./AuthContext";

export function authContextFixture(overrides: Partial<AuthContextType> = {}): AuthContextType {
  return {
    user: null,
    isAdmin: false,
    isEditor: false,
    loading: false,
    afterSessionRead: action => action(Boolean(overrides.user)),
    verificationError: "",
    logoutError: "",
    clearVerificationError: () => {},
    refreshSession: async () => null,
    getSessionRefreshOperationId: () => undefined,
    logout: async () => {},
    login: async () => ({ success: true }),
    ...overrides,
  };
}
