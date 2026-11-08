import { action, query } from "./_generated/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { v } from "convex/values";

export const workosEnvStatus = action({
  args: {},
  handler: async () => ({
    deploymentUrl: process.env.CONVEX_CLOUD_URL ?? null,
    hasWorkosClientId: Boolean(process.env.WORKOS_CLIENT_ID),
    hasWorkosApiKey: Boolean(process.env.WORKOS_API_KEY),
    hasWorkosServerApiKey: Boolean(process.env.WORKOS_SERVER_API_KEY),
    hasBackofficeWorkosApiKey: Boolean(process.env.BACKOFFICE_WORKOS_API_KEY),
    hasWorkosAdminEmails: Boolean(process.env.WORKOS_ADMIN_EMAILS),
    workosClientId: process.env.WORKOS_CLIENT_ID ?? null,
    workosAdminEmails: process.env.WORKOS_ADMIN_EMAILS ?? null,
  }),
});

export const workosEnvStatusQuery = query({
  args: {},
  handler: async () => ({
    deploymentUrl: process.env.CONVEX_CLOUD_URL ?? null,
    hasWorkosAdminEmails: Boolean(process.env.WORKOS_ADMIN_EMAILS),
    hasWorkosApiKey: Boolean(process.env.WORKOS_API_KEY),
    hasWorkosServerApiKey: Boolean(process.env.WORKOS_SERVER_API_KEY),
    hasBackofficeWorkosApiKey: Boolean(process.env.BACKOFFICE_WORKOS_API_KEY),
    hasWorkosClientId: Boolean(process.env.WORKOS_CLIENT_ID),
    workosAdminEmails: process.env.WORKOS_ADMIN_EMAILS ?? null,
    workosClientId: process.env.WORKOS_CLIENT_ID ?? null,
  }),
});

export const inspectWorkosToken = action({
  args: {
    accessToken: v.string(),
  },
  handler: async (_ctx, args) => {
    const clientId = process.env.WORKOS_CLIENT_ID;
    const apiHostname = process.env.WORKOS_API_HOSTNAME ?? "api.workos.com";
    const adminUserIds = (process.env.WORKOS_ADMIN_USER_IDS ?? "")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);

    if (!clientId) {
      return { error: "missing_client_id", adminUserIds };
    }

    try {
      const jwks = createRemoteJWKSet(
        new URL(process.env.WORKOS_JWKS_URL ?? `https://${apiHostname}/sso/jwks/${clientId}`)
      );
      const { payload } = await jwtVerify(args.accessToken, jwks, {
        audience: clientId,
        issuer: process.env.WORKOS_ISSUER ?? `https://${apiHostname}/user_management/${clientId}`,
      });

      return {
        adminUserIds,
        audience: payload.aud,
        issuer: payload.iss,
        subject: payload.sub,
      };
    } catch (error) {
      return {
        adminUserIds,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
