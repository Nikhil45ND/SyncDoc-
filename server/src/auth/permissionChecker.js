import { isCollabRole, pickUserColor, verifyJwtToken } from './jwtVerifier.js';

function isObjectRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Verifies user authentication and document-level access permissions before
 * allowing WebSocket upgrade or Yjs room join.
 *
 * Supports:
 * 1. Remote Member 2 backend verification (`PERMISSION_API_URL`)
 * 2. Local JWT verification + in-memory ACL registry
 * 3. Optional development fallback when `allowDevAuth` is enabled and no token is sent
 */
export class DefaultPermissionChecker {
  constructor(options) {
    this.options = options;
    this.docAcls = new Map();
  }

  setDocumentAccess(docId, userId, role) {
    let acl = this.docAcls.get(docId);
    if (!acl) {
      acl = new Map();
      this.docAcls.set(docId, acl);
    }
    acl.set(userId, role);
  }

  revokeDocumentAccess(docId, userId) {
    this.docAcls.get(docId)?.delete(userId);
  }

  async checkAccess(input) {
    if (this.options.permissionApiUrl) {
      const remoteResult = await this.checkRemoteApi(input);
      if (remoteResult !== null) {
        return remoteResult;
      }
    }

    if (input.token) {
      const claims = verifyJwtToken(input.token, this.options.jwtSecret);
      if (!claims) {
        return {
          allowed: false,
          statusCode: 401,
          reason: 'Invalid or expired authentication token.',
        };
      }

      const aclForDoc = this.docAcls.get(input.docId);
      let resolvedRole = null;

      if (aclForDoc) {
        resolvedRole = aclForDoc.get(claims.sub) ?? null;
        if (!resolvedRole) {
          return {
            allowed: false,
            statusCode: 403,
            reason: `User ${claims.sub} does not have permission to access document ${input.docId}.`,
          };
        }
      } else if (claims.docRoles && claims.docRoles[input.docId]) {
        resolvedRole = claims.docRoles[input.docId] ?? null;
      } else if (claims.docRoles) {
        return {
          allowed: false,
          statusCode: 403,
          reason: `Token does not grant access to document ${input.docId}.`,
        };
      } else {
        resolvedRole = claims.role ?? 'editor';
      }

      if (!resolvedRole) {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'Insufficient permissions for document collaboration.',
        };
      }

      const displayName = claims.displayName ?? claims.name ?? claims.sub;
      return {
        allowed: true,
        role: resolvedRole,
        user: {
          userId: claims.sub,
          displayName,
          color: pickUserColor(claims.sub),
        },
      };
    }

    if (this.options.allowDevAuth) {
      const devUserId = input.devParams?.userId?.trim();
      const devName = input.devParams?.displayName?.trim();
      const devRoleRaw = input.devParams?.role?.trim();

      if (devRoleRaw === 'none') {
        return {
          allowed: false,
          statusCode: 403,
          reason: 'Access denied for this document.',
        };
      }

      const userId = devUserId && devUserId.length > 0 ? devUserId : 'guest-user';
      const aclForDoc = this.docAcls.get(input.docId);
      if (aclForDoc && !aclForDoc.has(userId)) {
        return {
          allowed: false,
          statusCode: 403,
          reason: `User ${userId} does not have permission to access document ${input.docId}.`,
        };
      }

      const role = aclForDoc?.get(userId) ?? (isCollabRole(devRoleRaw) ? devRoleRaw : 'editor');

      return {
        allowed: true,
        role,
        user: {
          userId,
          displayName: devName && devName.length > 0 ? devName : userId,
          color: pickUserColor(userId),
        },
      };
    }

    return {
      allowed: false,
      statusCode: 401,
      reason: 'Missing authentication token.',
    };
  }

  async checkRemoteApi(input) {
    if (!this.options.permissionApiUrl) return null;
    if (!input.token) {
      return {
        allowed: false,
        statusCode: 401,
        reason: 'Authentication token required for remote permission verification.',
      };
    }

    const baseUrl = this.options.permissionApiUrl.replace(/\/+$/, '');
    const endpoint = `${baseUrl}/${encodeURIComponent(input.docId)}/access`;

    const headers = {
      Authorization: `Bearer ${input.token}`,
      Accept: 'application/json',
    };
    if (this.options.internalServiceToken) {
      headers['X-Internal-Service-Token'] = this.options.internalServiceToken;
    }

    let response;
    try {
      response = await fetch(endpoint, { method: 'GET', headers });
    } catch {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Permission verification service unavailable.',
      };
    }

    if (response.status === 401) {
      return { allowed: false, statusCode: 401, reason: 'Unauthorized token.' };
    }
    if (response.status === 403 || !response.ok) {
      return { allowed: false, statusCode: 403, reason: 'Forbidden document access.' };
    }

    let parsed;
    try {
      parsed = await response.json();
    } catch {
      return { allowed: false, statusCode: 403, reason: 'Invalid permission service response.' };
    }

    if (!isObjectRecord(parsed)) {
      return { allowed: false, statusCode: 403, reason: 'Invalid permission service response.' };
    }

    if (parsed.allowed !== true) {
      return {
        allowed: false,
        statusCode: 403,
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'Document access denied.',
      };
    }

    const role = isCollabRole(parsed.role) ? parsed.role : 'viewer';
    const userObj = isObjectRecord(parsed.user) ? parsed.user : null;
    const rawUserId =
      userObj && typeof userObj.userId === 'string'
        ? userObj.userId
        : userObj && typeof userObj.id === 'string'
          ? userObj.id
          : 'authenticated-user';
    const rawDisplayName =
      userObj && typeof userObj.displayName === 'string'
        ? userObj.displayName
        : userObj && typeof userObj.name === 'string'
          ? userObj.name
          : rawUserId;

    return {
      allowed: true,
      role,
      user: {
        userId: rawUserId,
        displayName: rawDisplayName,
        color: pickUserColor(rawUserId),
      },
    };
  }
}
