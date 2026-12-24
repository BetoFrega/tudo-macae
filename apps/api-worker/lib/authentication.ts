import z from "zod";
import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins/jwt";
import { oauthProvider } from "@better-auth/oauth-provider";
import {
  createAuthMiddleware,
  createAuthEndpoint,
  formCsrfMiddleware,
  APIError,
} from "better-auth/api";
import { createAccountRecovery } from "@tudomacae/authentication/account-recovery";
import { createAuthenticationAttemptLimit } from "@tudomacae/authentication/attempt-limit";
import { readIdentityAccount } from "./db/identityAccounts";
import {
  issuePasswordRecovery,
  completePasswordRecovery,
  readPasswordRecovery,
} from "./db/passwordRecovery";
import { authenticationRateLimitStorage } from "./db/rateLimits";
import type { AuthenticationMail, WorkerDependencies } from "./workerDependencies";
import { admitsHumanChallenge, admitsSyntheticJourney, type HumanChallengeEnv } from "./humanChallenge";
import { passwordRecoveryMail } from "./accountMails";

/** The MCP endpoint is the only protected resource; its URL is the access token audience. */
export function mcpResource(env: Pick<Env, "PUBLIC_APP_ORIGIN">) {
  return new URL("/api/mcp", env.PUBLIC_APP_ORIGIN).href;
}

export function authentication(env: HumanChallengeEnv, dependencies: WorkerDependencies & { authenticationDatabase: D1Database }, target?: string) {
  async function admitsChallengedRequest(path: string, headers: Headers, email: unknown) {
    if (await admitsSyntheticJourney(path, headers, email, env)) {
      console.warn(JSON.stringify({ severity: "WARNING", event: "authentication.synthetic_journey.admitted", service: "api-worker", environment: env.WORKERS_ENVIRONMENT, path }));
      return true;
    }
    return admitsHumanChallenge(path, headers, env, dependencies.verifyHumanChallenge, (category, status) => dependencies.reportHumanChallengeUnavailable?.(category, status));
  }
  const database = dependencies.authenticationDatabase;
  const limiter = createAuthenticationAttemptLimit(authenticationRateLimitStorage(database, env.BETTER_AUTH_SECRET, Date.now));
  return betterAuth({
    database,
    rateLimit: {
      enabled: true,
      customStorage: {
        consume: (key, rule) => limiter.consume({
          networkKey: key,
          operation: key.slice(key.indexOf("|") + 1),
          ...(target === undefined ? {} : { accountAddress: target }),
          rule,
        }),
      },
    },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.PUBLIC_APP_ORIGIN,
    basePath: "/api/auth",
    trustedOrigins: [env.PUBLIC_APP_ORIGIN],
    plugins: [
      // Access tokens are JWTs signed by keys stored in `jwks`; the session itself never becomes a JWT.
      jwt({ disableSettingJwtHeader: true }),
      // Claude connectors register themselves (RFC 7591) and act for the administrator who consents.
      // Registration grants nothing: authorization needs a session and consent, and the MCP endpoint re-checks the account.
      oauthProvider({
        loginPage: "/conectar",
        consentPage: "/conectar/permitir",
        scopes: ["openid", "profile", "email", "offline_access"],
        resources: [{ identifier: mcpResource(env), name: "MCP do Tudo Macaé" }],
        resourceSeedScope: "process",
        clientRegistrationDefaultResources: [mcpResource(env)],
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
      }),
      {
        id: "account-recovery",
        endpoints: {
          resetPassword: createAuthEndpoint(
            "/reset-password",
            {
              method: "POST",
              use: [formCsrfMiddleware],
              body: z.object({ token: z.string(), newPassword: z.string() }),
            },
            async (ctx) => {
              const recovery = createAccountRecovery({
                now: Date.now,
                read: token => readPasswordRecovery(database, token),
                hashPassword: ctx.context.password.hash,
                complete: (proof, hash) =>
                  completePasswordRecovery(database, proof, hash, Date.now()),
              });
              const result = await recovery.reset(
                ctx.body.token,
                ctx.body.newPassword,
              );
              if (!result.success)
                throw new APIError("BAD_REQUEST", {
                  code: "INVALID_TOKEN",
                  message: result.error,
                });
              return ctx.json({ status: true, email: result.email });
            },
          ),
        },
      },
    ],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 6,
      maxPasswordLength: 4096,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, token }) {
        if ((await readIdentityAccount(database, user.id))?.disabled !== false)
          return;
        await issuePasswordRecovery(
          database,
          token,
          user.id,
          user.email,
          Date.now(),
        );
        const url = new URL("/minha-conta/acao", env.PUBLIC_APP_ORIGIN);
        url.searchParams.set("mode", "resetPassword");
        url.searchParams.set("token", token);
        const mail: AuthenticationMail = {
          to: user.email,
          from: env.EMAIL_FROM,
          ...passwordRecoveryMail(url.href),
        };
        if (dependencies.sendMail) await dependencies.sendMail(mail, env);
        else await env.EMAIL.send(mail);
      },
    },
    session: {
      freshAge: 0,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      expiresIn: 60 * 60 * 24 * 5,
    },
    user: {
      additionalFields: {
        disabled: { type: "boolean", defaultValue: false, input: false },
        migrated: { type: "boolean", defaultValue: false, input: false },
      },
    },
    advanced: {
      // Each request builds its own instance, so the schema check would introspect D1 (three round trips) on every one;
      // authenticationRuntimeRoundTripTests.ts compares this configuration with the migrations instead.
      // Without joins, reading a session takes one round trip for it and another for its user.
      database: { validateSchema: false, joins: true },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      useSecureCookies: false,
      cookies: {
        session_token: {
          name: "session",
          attributes: {
            secure: new URL(env.PUBLIC_APP_ORIGIN).protocol === "https:",
          },
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const user = await readIdentityAccount(database, session.userId);
            if (!user || user.disabled) return false;
          },
          after: async (session) => {
            await database.prepare("UPDATE user SET lastSignIn=? WHERE id=?")
              .bind(Date.now(), session.userId)
              .run();
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!(await admitsChallengedRequest(ctx.path, ctx.headers ?? new Headers(), ctx.body?.email)))
          throw new APIError("FORBIDDEN", {
            code: "HUMAN_CHALLENGE_FAILED",
            message: "Confirme que você não é um robô e tente novamente.",
          });
        if (
          ctx.path === "/sign-in/email"
          && typeof ctx.body?.email === "string"
        ) {
          const user = await database.prepare(
            "SELECT disabled FROM user WHERE email = ?",
          )
            .bind(ctx.body.email.toLowerCase())
            .first<{ disabled: number }>();
          if (user?.disabled)
            throw new APIError("FORBIDDEN", {
              code: "INVALID_CREDENTIALS",
              message: "Não foi possível entrar.",
            });
        }
        if (ctx.path === "/sign-up/email")
          return { context: { ...ctx, body: { ...ctx.body, name: "" } } };
      }),
    },
    logger: { disabled: true },
  });
}
