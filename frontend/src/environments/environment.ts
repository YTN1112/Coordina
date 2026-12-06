// Development environment configuration
export const environment = {
  production: false,
  
  // Azure AD / Microsoft Entra ID Configuration
  msalConfig: {
    auth: {
      clientId: 'a2a8183c-461d-4764-afee-35e95ac89226',
      authority: 'https://login.microsoftonline.com/common',
      redirectUri: 'http://localhost:4200',
      postLogoutRedirectUri: 'http://localhost:4200'
    }
  },
  
  // API Configuration
  apiConfig: {
    baseUrl: 'http://localhost:5001/api',
    scopes: ['user.read'] // Microsoft Graph scopes if needed
  }
};
