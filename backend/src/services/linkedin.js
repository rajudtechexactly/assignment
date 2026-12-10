const axios = require('axios');
const config = require('../config');

const AUTH_BASE = 'https://www.linkedin.com/oauth/v2';
const API_BASE = 'https://api.linkedin.com/v2';

const http = axios.create({ timeout: 15000 });

class LinkedInError extends Error {
  constructor(message, { status = null, retryable = false, duplicateUrn = null } = {}) {
    super(message);
    this.name = 'LinkedInError';
    this.status = status;
    this.retryable = retryable;
    this.duplicateUrn = duplicateUrn;
  }
}

// Turns an axios error into something the worker can make decisions on.
// Retry on: network errors/timeouts, 429, 5xx. Everything else is permanent.
function toLinkedInError(err) {
  if (!err.response) {
    return new LinkedInError(`Network error: ${err.code || err.message}`, { retryable: true });
  }

  const { status, data } = err.response;
  const message = (data && (data.message || data.error_description || data.error)) || `HTTP ${status}`;

  // LinkedIn answers 422 when the exact same text was already posted.
  // Example: "Content is a duplicate of urn:li:share:7123456789"
  if (status === 422 && /duplicate/i.test(message)) {
    const match = message.match(/urn:li:(share|ugcPost):\d+/);
    return new LinkedInError(message, { status, duplicateUrn: match ? match[0] : 'duplicate' });
  }

  const retryable = status === 429 || status >= 500;
  return new LinkedInError(message, { status, retryable });
}

function getAuthorizationUrl(state) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.linkedin.clientId,
    redirect_uri: config.linkedin.redirectUri,
    state,
    scope: config.linkedin.scopes.join(' '),
  });
  return `${AUTH_BASE}/authorization?${params.toString()}`;
}

async function exchangeCodeForToken(code) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: config.linkedin.clientId,
    client_secret: config.linkedin.clientSecret,
    redirect_uri: config.linkedin.redirectUri,
  });

  try {
    const { data } = await http.post(`${AUTH_BASE}/accessToken`, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return data; // { access_token, expires_in, refresh_token?, scope }
  } catch (err) {
    throw toLinkedInError(err);
  }
}

async function getUserInfo(accessToken) {
  try {
    const { data } = await http.get(`${API_BASE}/userinfo`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return data; // { sub, name, email, picture, ... }
  } catch (err) {
    throw toLinkedInError(err);
  }
}

async function createTextPost(accessToken, memberId, text) {
  const payload = {
    author: `urn:li:person:${memberId}`,
    lifecycleState: 'PUBLISHED',
    specificContent: {
      'com.linkedin.ugc.ShareContent': {
        shareCommentary: { text },
        shareMediaCategory: 'NONE',
      },
    },
    visibility: {
      'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
    },
  };

  try {
    const res = await http.post(`${API_BASE}/ugcPosts`, payload, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'X-Restli-Protocol-Version': '2.0.0',
        'Content-Type': 'application/json',
      },
    });
    // id comes back in the header, body has it too on some versions
    const urn = res.headers['x-restli-id'] || (res.data && res.data.id);
    return { urn };
  } catch (err) {
    throw toLinkedInError(err);
  }
}

module.exports = {
  LinkedInError,
  toLinkedInError,
  getAuthorizationUrl,
  exchangeCodeForToken,
  getUserInfo,
  createTextPost,
};
