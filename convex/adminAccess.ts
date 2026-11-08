import { createRemoteJWKSet, jwtVerify } from "jose";

export type AdminAccess = "missing" | "denied" | "granted";

type WorkOSUser = {
  id: string;
  email?: string;
  firstName?: string | null;
  lastName?: string | null;
};

const DEFAULT_ADMIN_USER_IDS = [
  "user_01kpgv2deh9ryh0e7d02ykew4s",
  "user_01kryvd6jgpajf4tdg2xptaqah",
];

const splitList = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

const getAdminUserIds = () =>
  splitList(process.env.BACKOFFICE_WORKOS_ADMIN_USER_IDS ?? process.env.WORKOS_ADMIN_USER_IDS);

const getApiHostname = () => process.env.WORKOS_API_HOSTNAME ?? "api.workos.com";
const getServerApiKey = () =>
  process.env.BACKOFFICE_WORKOS_API_KEY ?? process.env.WORKOS_SERVER_API_KEY ?? process.env.WORKOS_API_KEY;

const getJwksUrl = (clientId: string) =>
  process.env.WORKOS_JWKS_URL ?? `https://${getApiHostname()}/sso/jwks/${clientId}`;

const getIssuer = (clientId: string) => process.env.WORKOS_ISSUER ?? `https://${getApiHostname()}/user_management/${clientId}`;

const getWorkOSUser = async (userId: string): Promise<WorkOSUser | null> => {
  const apiKey = getServerApiKey();

  if (!apiKey) {
    return null;
  }

  const response = await fetch(`https://${getApiHostname()}/user_management/users/${userId}`, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`WorkOS user lookup failed: ${response.status}`);
  }

  return (await response.json()) as WorkOSUser;
};

export const getLegacyAdminAccess = (adminKey?: string): AdminAccess => {
  if (process.env.ENABLE_LEGACY_ADMIN_KEY !== "true") {
    return "missing";
  }

  const configuredKey = process.env.ADMIN_PORTAL_KEY;

  if (!configuredKey) {
    return "missing";
  }

  if (!adminKey || adminKey !== configuredKey) {
    return "denied";
  }

  return "granted";
};

export const verifyWorkOSAdminAccess = async (
  accessToken?: string
): Promise<{ access: AdminAccess; user: WorkOSUser | null }> => {
  const clientId = process.env.WORKOS_CLIENT_ID;
  const adminUserIds = getAdminUserIds();
  const effectiveAdminUserIds = adminUserIds.length > 0 ? adminUserIds : DEFAULT_ADMIN_USER_IDS;
  const canCheckEmails = Boolean(process.env.WORKOS_ADMIN_EMAILS) && Boolean(getServerApiKey());

  if (!accessToken || !clientId || (effectiveAdminUserIds.length === 0 && !canCheckEmails)) {
    return {
      access: "missing",
      user: null,
    };
  }

  const jwks = createRemoteJWKSet(new URL(getJwksUrl(clientId)));
  const { payload } = await jwtVerify(accessToken, jwks, {
    issuer: getIssuer(clientId),
  });
  const tokenClientId = typeof payload.client_id === "string" ? payload.client_id : null;

  if (tokenClientId !== clientId) {
    return {
      access: "denied",
      user: null,
    };
  }

  const userId = payload.sub;

  if (!userId) {
    return {
      access: "denied",
      user: null,
    };
  }

  if (effectiveAdminUserIds.length > 0) {
    const normalizedUserId = String(userId).trim().toLowerCase();

    return {
      access: effectiveAdminUserIds.includes(normalizedUserId) ? "granted" : "denied",
      user: {
        id: normalizedUserId,
      },
    };
  }

  const user = await getWorkOSUser(userId);
  const adminEmails = splitList(process.env.WORKOS_ADMIN_EMAILS);
  const email = user?.email?.toLowerCase();

  if (!email || !adminEmails.includes(email)) {
    return {
      access: "denied",
      user,
    };
  }

  return {
    access: "granted",
    user,
  };
};

export const verifyAdminAccess = async ({
  accessToken,
  adminKey,
}: {
  accessToken?: string;
  adminKey?: string;
}): Promise<{ access: AdminAccess; user: WorkOSUser | null }> => {
  if (accessToken) {
    return await verifyWorkOSAdminAccess(accessToken);
  }

  return {
    access: getLegacyAdminAccess(adminKey),
    user: null,
  };
};
