// Production configuration: the Angular app and the API are served from the
// same Vercel deployment, so the API is reached with a relative URL and the
// MSAL redirect URIs follow whatever origin the app is served from.
const origin = typeof window !== 'undefined' ? window.location.origin : '';

export const environment = {
  production: true,

  msalConfig: {
    auth: {
      clientId: 'a2a8183c-461d-4764-afee-35e95ac89226',
      authority: 'https://login.microsoftonline.com/common',
      redirectUri: origin,
      postLogoutRedirectUri: origin
    }
  },

  apiConfig: {
    baseUrl: '/api',
    scopes: ['user.read']
  }
};
