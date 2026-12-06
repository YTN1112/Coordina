// Production configuration: the Angular app and the API are served from the
// same Vercel deployment, so the API is reached with a relative URL and the
// MSAL redirect URIs follow whatever origin the app is served from.
const origin = typeof window !== 'undefined' ? window.location.origin : '';

export const environment = {
  production: true,

  msalConfig: {
    auth: {
      clientId: '09d56e44-fd10-487e-9317-28eb66999f9e',
      authority: 'https://login.microsoftonline.com/4de56939-a91e-4cd1-8285-e289916648ff',
      redirectUri: origin,
      postLogoutRedirectUri: origin
    }
  },

  apiConfig: {
    baseUrl: '/api',
    scopes: ['user.read']
  }
};
